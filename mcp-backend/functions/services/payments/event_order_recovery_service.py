"""Recovery of verified captures; never issues a capture or refund."""
from datetime import datetime, timedelta
from decimal import Decimal, InvalidOperation

from paypalserversdk.exceptions.api_exception import ApiException

from config.firebase_config import db
from errors.service_errors import ConflictError, ExternalServiceError, NotFoundError
from mappers.purchase_mappers import order_capture_to_response
from models import EventOrder, EventPurchaseAccessType, PayPalOrderInfo, PurchaseTypes
from repositories.checkout_recovery_repository import discount_release_is_complete, release_declined_checkout
from repositories.order_repository import NON_RECOVERABLE_ORDER_STATUSES
from repositories.participant_repository import ParticipantRepository
from repositories.purchase_repository import PurchaseRepository
from services.payments.event_payment_service import EventPaymentService
from utils.events_utils import ensure_event_is_active, normalize_email


MINIMUM_RECOVERY_AGE = timedelta(minutes=2)


class EventOrderRecoveryService:
    def __init__(self, payments=None):
        self.payments = payments or EventPaymentService.instance()

    @staticmethod
    def _money(value):
        try:
            result = Decimal(str(value))
            if not result.is_finite() or result < 0 or result != result.quantize(Decimal('0.01')):
                raise ValueError()
            return result
        except (InvalidOperation, TypeError, ValueError) as exc:
            raise ConflictError('Invalid payment amount: manual verification required') from exc

    def read_payment_outcome(self, order):
        """Check PayPal without changing the order, reservation or payment."""
        try:
            response = self.payments._get_paypal_gateway().get_order(order.order_id)
        except ApiException as exc:
            raise ExternalServiceError('Unable to verify PayPal order') from exc
        if not 200 <= response.status_code < 300:
            raise ExternalServiceError('Unable to verify PayPal order')
        try:
            body = response.payload
            units = body['purchase_units']
            if body['id'] != order.order_id or len(units) != 1 or units[0]['reference_id'] != order.event_id:
                raise ValueError()
            payment_records = units[0]['payments']
            if payment_records.get('refunds') or payment_records.get('authorizations'):
                raise ValueError()
            captures = payment_records['captures']
            if len(captures) != 1 or captures[0].get('final_capture') is not True:
                raise ValueError()
            info = PayPalOrderInfo.from_payload(body)
            if not isinstance(info.capture.capture_id, str) or not info.capture.capture_id.strip():
                raise ValueError()
            if info.capture.currency_code != 'EUR':
                raise ValueError()
            gross = self._money(info.capture.amount_value)
            if gross != self._money(order.total):
                raise ValueError()
            # Sandbox reports CREATED after a final card refusal. The capture record
            # carries the outcome even if the order status did not advance.
            if (info.capture.status == 'DECLINED' and body.get('intent') == 'CAPTURE'
                    and info.status in {'CREATED', 'COMPLETED'}):
                return 'DECLINED', None
            if info.status != 'COMPLETED' or info.capture.status != 'COMPLETED':
                raise ValueError()
            if self._money(info.capture.paypal_fee) + self._money(info.capture.net_amount) != gross:
                raise ValueError()
            breakdown = captures[0]['seller_receivable_breakdown']
            for field in ('paypal_fee', 'net_amount'):
                if breakdown[field].get('currency_code') != 'EUR':
                    raise ValueError()
            paid_at = datetime.fromisoformat(info.capture.create_time.replace('Z', '+00:00'))
            if paid_at.tzinfo is None or not info.payer.email:
                raise ValueError()
            return 'COMPLETED', info
        except (ConflictError, KeyError, TypeError, ValueError, AttributeError, IndexError):
            return 'UNCERTAIN', None

    def _read_capture(self, order):
        outcome, info = self.read_payment_outcome(order)
        if outcome != 'COMPLETED':
            raise ConflictError('Payment is not a verified final capture for this order')
        return info

    def verify_interrupted_checkout(self, order_id):
        """Reconcile a due checkout request. This path never issues a PayPal capture."""
        request = db.collection('checkout_recovery_requests').document(order_id).get()
        recovery = request.to_dict() or {}
        snapshot = db.collection('orders').document(order_id).get()
        raw = snapshot.to_dict() or {}
        started = raw.get('captureStartedAt')
        if (recovery.get('orderId') != order_id or raw.get('captureStarted') is not True
                or not isinstance(started, datetime) or started.tzinfo is None
                or any(not raw.get(key) or raw[key] != recovery.get(key)
                       for key in ('captureStartedAt', 'eventId', 'capacityReservationId'))
                or raw.get('discountCodeId') != recovery.get('discountCodeId')):
            raise ConflictError('Missing or inconsistent checkout recovery request')
        if snapshot.read_time - started < MINIMUM_RECOVERY_AGE:
            return 'not_due'
        order = EventOrder.from_firestore(raw, order_id)
        hold_ref = db.document(f'event_capacity/{order.event_id}/reservations/{order.capacity_reservation_id}')
        hold = hold_ref.get().to_dict() or {}
        if hold.get('orderId') != order_id or hold.get('count') != len(order.participants):
            raise ConflictError('Checkout recovery reservation does not match the order')
        if order.order_status != 'DECLINED' and order.order_status in NON_RECOVERABLE_ORDER_STATUSES:
            raise ConflictError('Checkout requires manual verification')
        if order.order_status == 'COMPLETED' and order.captured and hold.get('state') == 'consumed':
            purchase = self.payments.purchase_repository.find_by_order(order_id)
            if (purchase and purchase.id == order.purchase_id == hold.get('purchaseId')
                    and purchase.status == purchase.capture_status == 'COMPLETED'
                    and purchase.participants_count == hold.get('count')):
                return 'complete'
            raise ConflictError('Checkout purchase and reservation do not match')
        if (order.order_status == 'DECLINED' and not order.captured and hold.get('state') == 'released'
                and discount_release_is_complete(order_id, order.discount_code_id, order.event_id)):
            return 'released'
        outcome, _ = self.read_payment_outcome(order)
        if outcome == 'COMPLETED':
            # Leave incomplete paid orders to the admin until recovery and refund writes share a fence.
            return 'manual_paid'
        if outcome == 'DECLINED':
            release_declined_checkout(snapshot, hold_ref)
            return 'released'
        return 'uncertain'

    def recover_order(self, order_id):
        payments = self.payments
        order = payments.order_repository.get_model(order_id)
        if not order:
            raise NotFoundError('Order not found')
        if order.order_id != order_id or order.purchase_type != PurchaseTypes.EVENT or not order.event_id:
            raise ConflictError('Invalid event order: manual verification required')
        if order.order_status in NON_RECOVERABLE_ORDER_STATUSES:
            raise ConflictError('Checkout requires manual verification')
        if order.membership_targets:
            raise ConflictError('Membership creation or renewal is outside recovery scope')
        if not isinstance(order.participants, list) or any(not isinstance(p, dict) for p in order.participants):
            raise ConflictError('Malformed stored checkout participants')
        try:
            participants = payments._participants_from_payload(order.participants)
        except ValueError as exc:
            raise ConflictError('Malformed stored checkout participant') from exc
        emails = {normalize_email(p.email) for p in participants}
        if not participants or len(emails) != len(participants):
            raise ConflictError('Missing or ambiguous checkout participants')
        lookup = order.membership_lookup
        if not isinstance(lookup, dict) or any(
            not isinstance(key, str) or not isinstance(value, dict) or normalize_email(key) not in emails
            for key, value in lookup.items()
        ) or len({normalize_email(key) for key in lookup}) != len(lookup):
            raise ConflictError('Malformed or unrelated stored membership lookup')
        price = self._money(order.event_price)
        fee = self._money(order.event_fee)
        original = self._money(order.original_price) if order.original_price is not None else None
        discount = self._money(order.discount_amount) if order.discount_amount is not None else None
        if order.discount_code_id:
            if original is None or discount is None or discount > original or len(participants) != 1:
                raise ConflictError('Invalid stored discount pricing')
            price = original - discount
        elif discount is not None:
            raise ConflictError('Discount amount without discount code')
        if (price + fee) * len(participants) != self._money(order.total):
            raise ConflictError('Stored ticket pricing does not match order total')
        price = float(price)
        try:
            ensure_event_is_active(payments._resolve_event_model(order.event_id, None))
        except ValueError as exc:
            raise ConflictError('Event is no longer available for recovery') from exc
        memberships = payments._membership_lookup_to_models(order.membership_lookup or {})
        for email, member in memberships.items():
            current = payments.membership_repository.get(member.id) if member.id else None
            if not current or normalize_email(current.email) != normalize_email(email):
                raise ConflictError('Missing or inconsistent membership reference')
        existing = payments.purchase_repository.find_by_order(order_id)
        if order.purchase_id and (not existing or order.purchase_id != existing.id):
            raise ConflictError('Order purchase link is inconsistent')
        if order.captured and order.order_status == 'COMPLETED' and existing:
            return order_capture_to_response(purchase_id=existing.id, payment_method=order.payment_method)

        payments.capacity_repository.assert_recoverable(order.event_id, order.capacity_reservation_id, order_id)
        info = self._read_capture(order)
        mode = order.purchase_mode or EventPurchaseAccessType.PUBLIC
        expected = payments._purchase_model(order_id, info, order.event_id, mode,
            order.discount_code_id, order.discount_code, order.discount_amount)
        if existing:
            PurchaseRepository.assert_same_checkout(existing, expected)
            expected_people = payments._event_participants(order.event_id, participants, [], existing.id,
                price, memberships, order.original_price,
                order.discount_code_id, order.discount_code)
            by_email = {p.email: p for p in expected_people}
            seen = set()
            for person in payments.participant_repository.list(order.event_id):
                if person.purchase_id != existing.id:
                    continue
                if person.email not in by_email or person.email in seen:
                    raise ConflictError('Unexpected or duplicate participants for this purchase')
                ParticipantRepository.assert_same_checkout(person, by_email[person.email])
                seen.add(person.email)

        if not order.captured:
            try:
                payments.order_repository.mark_captured(order_id, info.payment_method)
            except ConflictError:
                # Another verified capture/recovery can win this claim; materializers
                # below share stable IDs and reject incompatible persisted records.
                current = payments.order_repository.get_model(order_id)
                if not current or not current.captured or current.order_status in NON_RECOVERABLE_ORDER_STATUSES:
                    raise
        current = payments.order_repository.get_model(order_id)
        if not current or current.order_status in NON_RECOVERABLE_ORDER_STATUSES:
            raise ConflictError('Checkout changed during payment verification')
        if order.discount_code_id:
            payments.discount_code_repository.reconcile_usage(order.discount_code_id, order_id)
        purchase_id = payments.save_purchase(order_id, info, order.event_id, mode,
            discount_code_id=order.discount_code_id, discount_code=order.discount_code,
            discount_amount=order.discount_amount)
        payments.order_repository.set_purchase_id(order_id, purchase_id)
        payments.capacity_repository.attach_purchase(order.event_id, order.capacity_reservation_id, order_id, purchase_id)
        payments.purchase_repository.update_participants(purchase_id, len(participants),
            sorted({member.id for member in memberships.values() if member.id}))
        payments.handle_event_participants(order.event_id, participants, [], purchase_id,
            price, memberships,
            price_original=order.original_price, discount_code_id=order.discount_code_id,
            discount_code=order.discount_code, capacity_reservation_id=order.capacity_reservation_id)
        payments.capacity_repository.complete(order.event_id, order.capacity_reservation_id, order_id, purchase_id)
        payments.order_repository.update_status(order_id, 'COMPLETED')
        return order_capture_to_response(purchase_id=purchase_id, payment_method=info.payment_method)
