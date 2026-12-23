"""Read-only views for checkout support and refund preparation."""
from datetime import datetime, timezone
from decimal import Decimal
import re

from google.cloud.firestore_v1 import FieldFilter
from paypalserversdk.exceptions.api_exception import ApiException

from config.firebase_config import db
from errors.service_errors import ConflictError, ExternalServiceError, NotFoundError
from services.payments.paypal_gateway import build_paypal_gateway

LIST_LIMIT = 100
IDENTIFIER = re.compile(r'[A-Za-z0-9_-]{1,128}')


def _identifier(value):
    return isinstance(value, str) and IDENTIFIER.fullmatch(value) is not None


def list_active_orders(event_id):
    if not db.document(f'events/{event_id}').get().exists:
        raise NotFoundError('Evento non trovato')
    holds = db.collection(f'event_capacity/{event_id}/reservations')
    capturing = list(holds.where(filter=FieldFilter('state', '==', 'capturing')).limit(LIST_LIMIT + 1).stream())
    recent = list(holds.where(filter=FieldFilter('expiresAt', '>', datetime.now(timezone.utc)))
                  .limit(LIST_LIMIT + 1).stream())
    truncated = len(capturing) > LIST_LIMIT or len(recent) > LIST_LIMIT
    active = capturing + [row for row in recent if (row.to_dict() or {}).get('state') == 'reserved']
    reservations = {}
    for row in active:
        data = row.to_dict()
        ident = data.get('orderId')
        if _identifier(ident):
            reservations.setdefault(ident, {})[row.id] = data
    refs = [db.document(f'orders/{ident}') for ident in list(reservations)[:LIST_LIMIT]]
    result = []
    for order in db.get_all(refs) if refs else ():
        data = order.to_dict() or {}
        token = data.get('capacityReservationId')
        hold = reservations[order.id].get(token) if _identifier(token) else None
        if data.get('eventId') != event_id or not hold:
            continue
        created = data.get('createdAt')
        result.append({
            'order_id': order.id,
            'order_status': data.get('orderStatus') or 'SCONOSCIUTO',
            'hold_state': hold['state'],
            'purchase_id': data.get('purchase_id'),
            'count': hold.get('count'),
            'created_at': created.isoformat() if isinstance(created, datetime) else None,
        })
    result.sort(key=lambda row: (row['created_at'] or '', row['order_id']), reverse=True)
    return {'orders': result, 'truncated': truncated or len(reservations) > LIST_LIMIT}


def _read_paypal_order(order_id, gateway):
    try:
        response = gateway.get_order(order_id)
    except ApiException as exc:
        raise ExternalServiceError('Verifica PayPal temporaneamente non disponibile') from exc
    if response.status_code != 200 or not isinstance(response.payload, dict):
        raise ExternalServiceError('Verifica PayPal temporaneamente non disponibile')
    return response.payload


def get_active_order_status(event_id, order_id, *, gateway=None):
    order = db.document(f'orders/{order_id}').get().to_dict() or {}
    hold_id = order.get('capacityReservationId')
    if order.get('eventId') != event_id or not _identifier(hold_id):
        raise NotFoundError('Ordine non trovato per questo evento')
    hold = db.document(f'event_capacity/{event_id}/reservations/{hold_id}').get().to_dict() or {}
    expiry = hold.get('expiresAt')
    active = hold.get('state') == 'capturing' or (
        hold.get('state') == 'reserved' and isinstance(expiry, datetime) and expiry.tzinfo is not None
        and expiry > datetime.now(timezone.utc))
    if hold.get('orderId') != order_id or not active:
        raise ConflictError('Prenotazione non più attiva. Aggiorna gli ordini.')
    body = _read_paypal_order(order_id, gateway or build_paypal_gateway())
    units = body.get('purchase_units') or []
    if (body.get('id') != order_id or not isinstance(units, list) or len(units) != 1
            or not isinstance(units[0], dict) or units[0].get('reference_id') != event_id):
        raise ConflictError('L’ordine restituito da PayPal non corrisponde al checkout.')
    payments = units[0].get('payments') or {}
    captures = payments.get('captures', []) if isinstance(payments, dict) else None
    if not isinstance(captures, list) or any(not isinstance(capture, dict) for capture in captures):
        raise ExternalServiceError('Stato delle catture PayPal non disponibile')
    known_order = ('CREATED', 'SAVED', 'APPROVED', 'VOIDED', 'COMPLETED', 'PAYER_ACTION_REQUIRED')
    known_capture = ('COMPLETED', 'DECLINED', 'PENDING', 'FAILED', 'REFUNDED', 'PARTIALLY_REFUNDED')
    return {
        'paypal_status': body.get('status') if body.get('status') in known_order else 'UNKNOWN',
        'capture_statuses': [
            capture.get('status') if capture.get('status') in known_capture else 'UNKNOWN'
            for capture in captures
        ],
    }


def _paypal_capture_status(order_id, event_id, purchase, gateway):
    body = _read_paypal_order(order_id, gateway)
    try:
        units = body['purchase_units']
        if body['id'] != order_id or len(units) != 1 or units[0]['reference_id'] != event_id:
            return 'inconsistent'
        payments = units[0]['payments']
        captures = payments['captures']
        if (len(captures) != 1 or payments.get('refunds') or payments.get('authorizations')
                or captures[0]['id'] != purchase['transaction_id']):
            return 'inconsistent'
        capture = captures[0]
        if (capture['amount']['currency_code'] != 'EUR'
                or Decimal(capture['amount']['value']) != Decimal(str(purchase['amount_total']))):
            return 'inconsistent'
        if body['status'] == 'COMPLETED' and capture['final_capture'] is True and capture['status'] == 'COMPLETED':
            return 'COMPLETED'
        return 'ineligible'
    except (AttributeError, ArithmeticError, IndexError, KeyError, TypeError, ValueError):
        return 'inconsistent'


def preview_paypal_refund(purchase_id, *, gateway=None):
    snapshot = db.document(f'purchases/{purchase_id}').get()
    if not snapshot.exists:
        raise NotFoundError('Acquisto non trovato')
    purchase = snapshot.to_dict() or {}
    event_id = purchase.get('event_id')
    order_id = purchase.get('order_id')
    amount = purchase.get('amount_total')
    currency = purchase.get('currency')
    expected_count = purchase.get('participants_count')
    blockers = []
    paypal_status = 'not_checked'
    paid = purchase.get('status') == purchase.get('capture_status') == 'COMPLETED'
    try:
        gross = Decimal(str(amount))
        amount_valid = gross.is_finite() and gross > 0 and gross == gross.quantize(Decimal('0.01'))
    except ArithmeticError:
        amount_valid = False
    if not paid or currency != 'EUR' or not amount_valid or not _identifier(purchase.get('transaction_id')):
        blockers.append('Acquisto senza cattura PayPal completata o già rimborsato.')

    order = db.document(f'orders/{order_id}').get().to_dict() if _identifier(order_id) else None
    if (not order or not _identifier(event_id) or order.get('eventId') != event_id
            or order.get('orderId') != order_id or order.get('purchase_id') != purchase_id
            or order.get('captured') is not True or order.get('orderStatus') != 'COMPLETED'):
        blockers.append('Ordine e acquisto non corrispondono.')
    elif not blockers:
        paypal_status = _paypal_capture_status(order_id, event_id, purchase, gateway or build_paypal_gateway())
        if paypal_status != 'COMPLETED':
            blockers.append('Stato o importo PayPal da verificare manualmente.')

    participants = []
    if _identifier(event_id):
        participants = [row.to_dict() for row in db.collection(f'participants/{event_id}/participants_event')
                        .where(filter=FieldFilter('purchase_id', '==', purchase_id)).limit(LIST_LIMIT + 1).stream()]
    if type(expected_count) is not int or not 1 <= expected_count <= LIST_LIMIT or len(participants) != expected_count:
        blockers.append('Il numero di biglietti registrati non coincide con l’acquisto.')
    participant_members = {person.get('membershipId') for person in participants if _identifier(person.get('membershipId'))}
    scan_refs = [db.document(f'entrance_scans/{event_id}/scans/{ident}') for ident in sorted(participant_members)]
    scanned = {doc.id for doc in db.get_all(scan_refs) if doc.exists} if scan_refs else set()
    checked_in = sum(
        bool(person.get('entered') or person.get('entered_at')
             or (_identifier(person.get('membershipId')) and person['membershipId'] in scanned))
        for person in participants
    )
    if checked_in:
        blockers.append('Ci sono ingressi già registrati.')
    member_ids = participant_members.copy()
    saved_memberships = purchase.get('membership_ids')
    if isinstance(saved_memberships, list):
        member_ids.update(ident for ident in saved_memberships if _identifier(ident))
    member_refs = [db.document(f'memberships/{ident}') for ident in sorted(member_ids)[:LIST_LIMIT]]
    affected = 0
    for member in db.get_all(member_refs) if member_refs else ():
        data = member.to_dict() or {}
        if not member.exists:
            blockers.append('Storico di una tessera non disponibile.')
            continue
        renewals = data.get('renewals') or []
        if data.get('purchase_id') == purchase_id or any(
                isinstance(row, dict) and row.get('purchase_id') == purchase_id for row in renewals):
            affected += 1
    targets = (order or {}).get('membershipTargets') or []
    if affected or targets or len(member_ids) > LIST_LIMIT:
        blockers.append('Verificare creazione o rinnovo della tessera prima del rimborso.')

    return {
        'purchase_id': purchase_id, 'order_id': order_id, 'event_id': event_id,
        'amount': format(gross, '.2f') if amount_valid else None, 'currency': currency,
        'participants_count': len(participants), 'checked_in_count': checked_in,
        'membership_count': affected, 'blockers': list(dict.fromkeys(blockers)),
        'paypal_status': paypal_status,
    }
