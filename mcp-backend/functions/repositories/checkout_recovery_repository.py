"""Atomic release of a checkout after a verified final refusal."""
from google.cloud import firestore
from google.cloud.firestore_v1 import FieldFilter
from google.cloud.firestore_v1.field_path import FieldPath

from config.firebase_config import db
from errors.service_errors import ConflictError


def release_declined_checkout(order_snapshot, hold_ref):
    """Apply provider evidence only to the same order version that was verified."""

    @firestore.transactional
    def release(transaction):
        current = order_snapshot.reference.get(transaction=transaction)
        hold = hold_ref.get(transaction=transaction).to_dict() or {}
        order = current.to_dict() or {}
        if current.update_time != order_snapshot.update_time:
            raise ConflictError('Checkout changed since the provider check')
        if (order.get('captured') is not False or order.get('purchase_id')
                or hold.get('purchaseId') or hold.get('orderId') != current.id
                or hold.get('state') not in ('capturing', 'released')):
            raise ConflictError('Checkout cannot be released')
        purchase = db.collection('purchases').where(filter=FieldFilter('order_id', '==', current.id))
        if purchase.limit(1).get(transaction=transaction):
            raise ConflictError('Checkout has a purchase')
        event_ref = db.collection('events').document(order['eventId'])
        if not event_ref.get(transaction=transaction).exists:
            raise ConflictError('Checkout event not found')
        discount_id = order.get('discountCodeId')
        if discount_id:
            _release_discount(transaction, discount_id, current.id, order['eventId'])
        transaction.update(hold_ref, {'state': 'released'})
        transaction.update(current.reference, {'orderStatus': 'DECLINED'})
        transaction.update(event_ref, {'capacityRevision': firestore.Increment(1)})

    release(db.transaction())


def discount_release_is_complete(order_id, discount_id, event_id):
    if not discount_id:
        return True
    discount_ref = db.collection('discount_codes').document(discount_id)
    discount = discount_ref.get().to_dict() or {}
    receipt = discount_ref.collection('reservation_receipts').document(order_id).get().to_dict() or {}
    return (discount.get('event_id') == event_id and receipt.get('state') == 'released'
            and order_id not in (discount.get('reservations') or {}))


def _release_discount(transaction, discount_id, order_id, event_id):
    discount_ref = db.collection('discount_codes').document(discount_id)
    receipt_ref = discount_ref.collection('reservation_receipts').document(order_id)
    discount = discount_ref.get(transaction=transaction).to_dict() or {}
    receipt = receipt_ref.get(transaction=transaction)
    if discount.get('event_id') != event_id:
        raise ConflictError('Checkout discount does not match the event')
    reservations = discount.get('reservations') or {}
    pending = reservations.get(order_id)
    if pending is None and (receipt.to_dict() or {}).get('state') == 'released':
        return
    if receipt.exists or not pending or pending.get('state') != 'capturing' or not pending.get('token'):
        raise ConflictError('Checkout discount requires manual verification')
    # Update only this order's reservation. Leave other orders and the usage count intact.
    reservation_path = FieldPath('reservations', order_id).to_api_repr()
    transaction.update(discount_ref, {reservation_path: firestore.DELETE_FIELD})
    transaction.create(receipt_ref, {'token': pending['token'], 'state': 'released'})
