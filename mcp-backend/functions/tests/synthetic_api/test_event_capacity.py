"""EVT-04: real emulator capacity, fake payment provider, no cloud mutations."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from dataclasses import replace
from types import SimpleNamespace
from threading import Barrier, local

import pytest
from paypalserversdk.exceptions.api_exception import ApiException

from api.public import event_payment_api
from config.firebase_config import db
from services.payments.paypal_gateway import PayPalGatewayResponse
from tests.synthetic_api.test_purchase_entrance_stats import create_order, order_payload


def another_group(sample, suffix):
    people = [replace(member, id=f'{member.id}-{suffix}', email=f'{suffix}-{member.email}',
                      phone=f'+998{suffix}{index}123456') for index, member in enumerate(sample.people)]
    for member in people:
        db.document('memberships/' + member.id).set(member.to_firestore())
    return SimpleNamespace(event=sample.event, people=people, now=sample.now)


def reservation(order_id):
    order = db.document('orders/' + order_id).get().to_dict()
    return db.document(f"event_capacity/{order['eventId']}/reservations/{order['capacityReservationId']}")


@pytest.mark.parametrize('capacity', [None, 0])
def test_event_without_capacity_sells_without_a_limit(http, sample, gateway, capacity):
    db.document('events/' + sample.event.id).update({'maxParticipants': capacity})
    first = create_order(http, sample)
    assert reservation(first).get().to_dict()['state'] == 'reserved'
    assert http.post('/orders', json=order_payload(another_group(sample, '7'))).status_code == 201
    assert http.post('/capture', json={'order_id': first}).status_code == 200


def test_same_buyer_retrying_an_unpaid_checkout_replaces_the_old_one(http, sample, gateway):
    db.document('events/' + sample.event.id).update({'maxParticipants': 10})
    first = create_order(http, sample)
    second = create_order(http, sample)
    assert reservation(first).get().to_dict()['state'] == 'released'
    assert reservation(second).get().to_dict()['state'] == 'reserved'
    # The abandoned checkout can no longer be charged; the new one pays normally.
    stale = http.post('/capture', json={'order_id': first})
    assert stale.status_code == 409, stale.get_json()
    assert gateway.capture_calls == 0
    assert http.post('/capture', json={'order_id': second}).status_code == 200
    assert gateway.capture_calls == 1
    assert sum(1 for _ in db.collection(f'participants/{sample.event.id}/participants_event').stream()) == len(sample.people)


def test_retry_does_not_double_count_the_replaced_seats(http, sample, gateway):
    db.document('events/' + sample.event.id).update({'maxParticipants': len(sample.people)})
    create_order(http, sample)
    create_order(http, sample)
    assert http.post('/orders', json=order_payload(another_group(sample, '8'))).status_code == 409


def test_retry_cannot_replace_a_payment_being_captured(http, sample, gateway):
    first = create_order(http, sample)
    reservation(first).update({'state': 'capturing'})
    second = http.post('/orders', json=order_payload(sample))
    assert second.status_code == 409 and 'checkout in corso' in second.get_json()['error']
    assert reservation(first).get().to_dict()['state'] == 'capturing'


def test_other_group_sharing_a_person_cannot_cancel_a_checkout(http, sample, gateway):
    first = create_order(http, sample)
    solo = order_payload(sample)
    solo['cart'][0]['participants'] = solo['cart'][0]['participants'][:1]
    response = http.post('/orders', json=solo)
    assert response.status_code == 409 and 'riprova tra 10 minuti' in response.get_json()['error']
    assert reservation(first).get().to_dict()['state'] == 'reserved'


@pytest.mark.parametrize('status', [400, 422])
def test_declined_payment_releases_seats_when_paypal_confirms_no_capture(http, sample, gateway, status):
    order_id = create_order(http, sample)
    gateway.capture_result = ApiException('Synthetic decline', SimpleNamespace(status_code=status))
    assert http.post('/capture', json={'order_id': order_id}).status_code == 502
    assert reservation(order_id).get().to_dict()['state'] == 'released'
    assert create_order(http, sample)


def test_declined_payment_keeps_seats_when_paypal_cannot_confirm(http, sample, gateway):
    order_id = create_order(http, sample)
    gateway.capture_result = ApiException('Synthetic decline', SimpleNamespace(status_code=422))
    gateway.read_result = PayPalGatewayResponse(503, {'error': 'unavailable'})
    assert http.post('/capture', json={'order_id': order_id}).status_code == 502
    assert reservation(order_id).get().to_dict()['state'] == 'capturing'


def test_provider_outage_keeps_seats_held(http, sample, gateway):
    order_id = create_order(http, sample)
    gateway.capture_result = ApiException('Synthetic outage', SimpleNamespace(status_code=503))
    assert http.post('/capture', json={'order_id': order_id}).status_code == 502
    assert reservation(order_id).get().to_dict()['state'] == 'capturing'


@pytest.mark.parametrize('capacity', [-1, 1, 'dieci'])
def test_invalid_or_insufficient_capacity_rejects_whole_group(http, sample, gateway, capacity):
    db.document('events/' + sample.event.id).update({'maxParticipants': capacity})
    response = http.post('/orders', json=order_payload(sample))
    assert response.status_code == 409, response.get_json()
    assert gateway.create_calls == 0
    assert not list(db.collection('orders').stream())


def test_exact_capacity_reserved_at_create_and_rejected_before_second_provider_call(http, sample, gateway):
    db.document('events/' + sample.event.id).update({'maxParticipants': 2})
    first = create_order(http, sample)
    held = reservation(first).get().to_dict()
    assert held['count'] == 2 and held['state'] == 'reserved'
    assert (held['expiresAt'] - held['createdAt']).total_seconds() == 600
    second = http.post('/orders', json=order_payload(another_group(sample, '9')))
    assert second.status_code == 409, second.get_json()
    assert gateway.create_calls == 1


@pytest.mark.parametrize('offset,expired', [(-1, False), (0, True), (1, True)])
def test_capture_deadline_before_at_after_ten_minutes(http, sample, gateway, monkeypatch, offset, expired):
    order_id = create_order(http, sample)
    ref = reservation(order_id)
    expiry = ref.get().to_dict()['expiresAt']
    from repositories import event_capacity_repository as capacity
    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return (expiry + timedelta(seconds=offset)).astimezone(tz)
    monkeypatch.setattr(capacity, 'datetime', Clock)
    response = http.post('/capture', json={'order_id': order_id})
    assert response.status_code == (409 if expired else 200), response.get_json()
    assert gateway.capture_calls == (0 if expired else 1)
    if expired:
        assert db.document('orders/' + order_id).get().to_dict()['captureStarted'] is False


def test_expired_hold_releases_places_without_cleanup_job(http, sample, gateway):
    db.document('events/' + sample.event.id).update({'maxParticipants': 2})
    first = create_order(http, sample)
    reservation(first).update({'expiresAt': datetime.now(timezone.utc) - timedelta(seconds=1)})
    second = create_order(http, sample)
    assert second != first
    assert http.post('/capture', json={'order_id': first}).status_code == 409
    assert gateway.capture_calls == 0


def test_provider_create_failure_releases_hold(http, sample, gateway):
    from services.payments.paypal_gateway import PayPalGatewayResponse
    db.document('events/' + sample.event.id).update({'maxParticipants': 2})
    gateway.create_result = PayPalGatewayResponse(503, {})
    assert http.post('/orders', json=order_payload(sample)).status_code == 502
    gateway.create_result = None
    create_order(http, sample)
    assert gateway.create_calls == 2


@pytest.mark.parametrize('definitive', [True, False])
def test_failed_or_unknown_capture_releases_only_when_definitive(http, sample, gateway, definitive):
    from services.payments.paypal_gateway import PayPalGatewayResponse
    db.document('events/' + sample.event.id).update({'maxParticipants': 2})
    order_id = create_order(http, sample)
    if definitive:
        gateway.bad_field, gateway.bad_state = 'capture_status', 'DECLINED'
    else:
        gateway.capture_result = PayPalGatewayResponse(503, {})
    failed = http.post('/capture', json={'order_id': order_id})
    assert failed.status_code == (400 if definitive else 502), failed.get_json()
    ref = reservation(order_id)
    if not definitive:
        ref.update({'expiresAt': datetime.now(timezone.utc) - timedelta(days=1)})
    gateway.capture_result = None
    retry = http.post('/orders', json=order_payload(sample))
    assert retry.status_code == (201 if definitive else 409), retry.get_json()
    assert gateway.capture_calls == 1


def test_legacy_order_without_hold_never_captures(http, sample, gateway):
    from google.cloud.firestore_v1 import DELETE_FIELD
    order_id = create_order(http, sample)
    db.document('orders/' + order_id).update({'capacityReservationId': DELETE_FIELD})
    response = http.post('/capture', json={'order_id': order_id})
    assert response.status_code == 409, response.get_json()
    assert gateway.capture_calls == 0


@pytest.mark.parametrize('iteration', range(3))
def test_two_simultaneous_orders_cannot_reserve_last_group(http, sample, gateway, monkeypatch, iteration):
    from tests.synthetic_api.test_concurrent_checkout import CAPTURE_DEADLINE_SECONDS
    db.document('events/' + sample.event.id).update({'maxParticipants': 2})
    repo = event_payment_api.event_payment_service.capacity_repository
    original = repo._commit
    ready = Barrier(2, timeout=10)
    once = local()
    def commit(*args, **kwargs):
        if kwargs.get('create') and not getattr(once, 'waited', False):
            once.waited = True
            ready.wait()
        return original(*args, **kwargs)
    monkeypatch.setattr(repo, '_commit', commit)
    payloads = [order_payload(sample), order_payload(another_group(sample, '9'))]
    def order(payload):
        with http.application.test_client() as client:
            response = client.post('/orders', json=payload)
            return response.status_code
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(order, payload) for payload in payloads]
        statuses = [f.result(timeout=CAPTURE_DEADLINE_SECONDS) for f in futures]
    assert sorted(statuses) == [201, 409]
    assert gateway.create_calls == 1
    assert len(list(db.collection('orders').stream())) == 1


@pytest.mark.parametrize('capacity', [None, 0, 1])
def test_admin_can_overbook_and_delete_releases_online_capacity(http, sample, gateway, capacity):
    from dto.participant_api import ParticipantCreateRequestDTO
    from services.events.participants_service import ParticipantsService
    service = ParticipantsService()
    event_ref = db.document('events/' + sample.event.id)
    event_ref.update({'maxParticipants': capacity})
    ids = []
    for index in range(3):
        dto = ParticipantCreateRequestDTO.model_validate({
            'event_id': sample.event.id, 'name': 'Admin', 'surname': 'Guest',
            'email': f'manual-{index}@example.com', 'phone': f'+999999{index}',
            'birthdate': '01-01-1990', 'payment_method': 'omaggio', 'price': 0,
        })
        ids.append(service.create(dto).id)
    assert len(list(db.collection(f'participants/{sample.event.id}/participants_event').stream())) == 3
    event_ref.update({'maxParticipants': 3})
    assert http.post('/orders', json=order_payload(sample)).status_code == 409
    for identifier in ids[:2]:
        service.delete(sample.event.id, identifier)
    create_order(http, sample)
    assert gateway.create_calls == 1


def test_paid_seats_are_not_double_counted_with_their_reservation(http, sample, gateway):
    db.document('events/' + sample.event.id).update({'maxParticipants': 4})
    first = create_order(http, sample)
    assert http.post('/capture', json={'order_id': first}).status_code == 200
    assert reservation(first).get().to_dict()['state'] == 'consumed'
    second_group, third_group = another_group(sample, 'second'), another_group(sample, 'third')
    second = create_order(http, second_group)
    assert http.post('/orders', json=order_payload(third_group)).status_code == 409
    assert http.post('/capture', json={'order_id': second}).status_code == 200
    assert http.post('/orders', json=order_payload(third_group)).status_code == 409
    assert gateway.capture_calls == 2


def test_partial_provisioning_keeps_only_unmaterialized_places_reserved(http, sample, gateway, monkeypatch):
    from tests.synthetic_api.test_order_recovery import pending_order
    db.document('events/' + sample.event.id).update({'maxParticipants': 4})
    first = pending_order(http, sample, gateway, monkeypatch, 'participant_created')
    second_group, third_group = another_group(sample, 'second'), another_group(sample, 'third')
    second = create_order(http, second_group)
    assert http.post('/orders', json=order_payload(third_group)).status_code == 409
    recovered = http.post('/recover-order', json={'order_id': first})
    assert recovered.status_code == 200, recovered.get_json()
    assert reservation(first).get().to_dict()['state'] == 'consumed'
    assert http.post('/capture', json={'order_id': second}).status_code == 200
    assert len(list(db.collection(f'participants/{sample.event.id}/participants_event').stream())) == 4
    assert gateway.capture_calls == 2


def test_admin_insert_does_not_revoke_an_existing_reservation(http, sample, gateway):
    from models import EventParticipant
    from repositories.participant_repository import ParticipantRepository
    db.document('events/' + sample.event.id).update({'maxParticipants': 2})
    order_id = create_order(http, sample)
    ParticipantRepository().create_from_model(sample.event.id, EventParticipant(name='Manual guest'))
    response = http.post('/capture', json={'order_id': order_id})
    assert response.status_code == 200, response.get_json()
    assert len(list(db.collection(f'participants/{sample.event.id}/participants_event').stream())) == 3


@pytest.mark.parametrize('after_write', [False, True])
def test_order_save_failure_never_leaks_a_live_hold(http, sample, gateway, monkeypatch, after_write):
    db.document('events/' + sample.event.id).update({'maxParticipants': 2})
    repo = event_payment_api.event_payment_service.order_repository
    original = repo.save
    def fail(*args):
        if after_write:
            original(*args)
        raise RuntimeError('Interrupted order save')
    with monkeypatch.context() as patch:
        patch.setattr(repo, 'save', fail)
        assert http.post('/orders', json=order_payload(sample)).status_code == 500
    create_order(http, sample)
    assert gateway.create_calls == 2


@pytest.mark.parametrize('field,value', [
    ('state', 'unknown'), ('state', None), ('count', True), ('count', -1),
    ('expiresAt', 'not-a-timestamp'),
])
def test_ambiguous_reservation_never_frees_capacity(http, sample, gateway, field, value):
    db.document('events/' + sample.event.id).update({'maxParticipants': 2})
    first = create_order(http, sample)
    reservation(first).update({field: value})
    response = http.post('/orders', json=order_payload(sample))
    assert response.status_code == 409, response.get_json()
    assert gateway.create_calls == 1



def test_reused_provider_order_id_cannot_overwrite_a_paid_order(http, sample, gateway):
    from services.payments.paypal_gateway import PayPalGatewayResponse
    db.document('events/' + sample.event.id).update({'maxParticipants': 4})
    first = create_order(http, sample)
    assert http.post('/capture', json={'order_id': first}).status_code == 200
    ref = db.document('orders/' + first)
    before = ref.get().to_dict()
    gateway.create_result = PayPalGatewayResponse(201, {'id': first, 'status': 'CREATED'})
    response = http.post('/orders', json=order_payload(another_group(sample, 'second')))
    assert response.status_code == 409, response.get_json()
    assert ref.get().to_dict() == before
    assert gateway.create_calls == 2
    assert gateway.capture_calls == 1


def test_capture_claim_loses_to_expiry_reallocation_before_provider(http, sample, gateway, monkeypatch):
    from threading import Event
    from repositories import event_capacity_repository as capacity
    db.document('events/' + sample.event.id).update({'maxParticipants': 2})
    first = create_order(http, sample)
    expiry = reservation(first).get().to_dict()['expiresAt']
    now = [expiry - timedelta(seconds=1)]
    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return now[0].astimezone(tz)
    monkeypatch.setattr(capacity, 'datetime', Clock)
    repo = event_payment_api.event_payment_service.capacity_repository
    original = repo._commit
    poised, resume = Event(), Event()
    def commit(*args, **kwargs):
        if args[2]['state'] == 'capturing':
            poised.set()
            assert resume.wait(timeout=10)
        return original(*args, **kwargs)
    monkeypatch.setattr(repo, '_commit', commit)
    def capture():
        with http.application.test_client() as client:
            return client.post('/capture', json={'order_id': first}).status_code
    with ThreadPoolExecutor(max_workers=1) as pool:
        future = pool.submit(capture)
        try:
            assert poised.wait(timeout=10)
            now[0] = expiry
            second = create_order(http, sample)
        finally:
            resume.set()
        assert future.result(timeout=20) == 409
    assert second != first
    assert gateway.capture_calls == 0
    assert db.document('orders/' + first).get().to_dict()['captureStarted'] is False


def test_admin_insert_invalidates_stale_online_availability_read(http, sample, gateway, monkeypatch):
    from threading import Event
    from models import EventParticipant
    from repositories.participant_repository import ParticipantRepository
    db.document('events/' + sample.event.id).update({'maxParticipants': 2})
    repo = event_payment_api.event_payment_service.capacity_repository
    original = repo._commit
    poised, resume = Event(), Event()
    def commit(*args, **kwargs):
        if kwargs.get('create'):
            poised.set()
            assert resume.wait(timeout=10)
        return original(*args, **kwargs)
    monkeypatch.setattr(repo, '_commit', commit)
    def create():
        with http.application.test_client() as client:
            return client.post('/orders', json=order_payload(sample)).status_code
    with ThreadPoolExecutor(max_workers=1) as pool:
        future = pool.submit(create)
        try:
            assert poised.wait(timeout=10)
            ParticipantRepository().create_from_model(sample.event.id, EventParticipant(name='Manual guest'))
        finally:
            resume.set()
        assert future.result(timeout=20) == 409
    assert gateway.create_calls == 0



def test_consumed_hold_cannot_recreate_participants_after_places_are_resold(http, sample, gateway, monkeypatch):
    from repositories.participant_repository import ParticipantRepository
    db.document('events/' + sample.event.id).update({'maxParticipants': 2})
    first = create_order(http, sample)
    orders = event_payment_api.event_payment_service.order_repository
    original = orders.update_status
    def fail_completion(order_id, status):
        if status == 'COMPLETED':
            raise RuntimeError('Interrupted after capacity completion')
        return original(order_id, status)
    with monkeypatch.context() as patch:
        patch.setattr(orders, 'update_status', fail_completion)
        assert http.post('/capture', json={'order_id': first}).status_code == 500
    assert reservation(first).get().to_dict()['state'] == 'consumed'
    people = db.collection(f'participants/{sample.event.id}/participants_event')
    # Simulate historical corruption bypassing the now-protected admin delete path.
    from errors.service_errors import ConflictError
    for doc in people.stream():
        with pytest.raises(ConflictError):
            ParticipantRepository().delete(sample.event.id, doc.id)
        doc.reference.delete()
    second = create_order(http, sample)
    response = http.post('/recover-order', json={'order_id': first})
    assert response.status_code == 409, response.get_json()
    assert list(people.stream()) == []
    assert reservation(second).get().to_dict()['state'] == 'reserved'
    assert gateway.capture_calls == 1


def test_expired_discounted_order_never_reserves_coupon_usage(http, sample, gateway):
    from tests.synthetic_api.test_order_recovery import create_checkout_order
    db.document('events/' + sample.event.id).update({'maxParticipants': 1})
    first = create_checkout_order(http, sample, gateway, discount=True)
    reservation(first).update({'expiresAt': datetime.now(timezone.utc) - timedelta(seconds=1)})
    response = http.post('/capture', json={'order_id': first})
    assert response.status_code == 409, response.get_json()
    code = db.document('discount_codes/recovery-discount').get().to_dict()
    assert code.get('reservations', {}) == {} and code['usedCount'] == 0
    payload = order_payload(sample)
    payload['cart'][0]['discountCode'] = 'RECOVER'
    second = http.post('/orders', json=payload)
    assert second.status_code == 201, second.get_json()
    captured = http.post('/capture', json={'order_id': second.get_json()['id']})
    assert captured.status_code == 200, captured.get_json()
    assert gateway.capture_calls == 1



def test_exhausted_coupon_releases_claimed_seats_without_provider_call(http, sample, gateway):
    from tests.synthetic_api.test_order_recovery import create_checkout_order
    db.document('events/' + sample.event.id).update({'maxParticipants': 1})
    first = create_checkout_order(http, sample, gateway, discount=True)
    db.document('discount_codes/recovery-discount').update({'usedCount': 1})
    response = http.post('/capture', json={'order_id': first})
    assert response.status_code == 409, response.get_json()
    assert reservation(first).get().to_dict()['state'] == 'released'
    create_order(http, sample)
    assert gateway.capture_calls == 0


def test_capture_records_recovery_before_calling_provider(http, sample, gateway, monkeypatch):
    order_id = create_order(http, sample)
    order_ref = db.document('orders/' + order_id)
    request_ref = db.document('checkout_recovery_requests/' + order_id)
    assert not request_ref.get().exists

    def lose_provider_response(requested_order_id):
        assert requested_order_id == order_id
        order = order_ref.get().to_dict()
        hold = reservation(order_id).get().to_dict()
        recovery_request = request_ref.get().to_dict()
        assert hold['state'] == 'capturing'
        assert order['captureStarted'] is True
        assert recovery_request == {
            'orderId': order_id,
            'eventId': sample.event.id,
            'capacityReservationId': order['capacityReservationId'],
            'discountCodeId': None,
            'captureStartedAt': order['captureStartedAt'],
        }
        assert recovery_request['captureStartedAt'].tzinfo is not None
        raise ApiException('Synthetic outage', SimpleNamespace(status_code=503))

    monkeypatch.setattr(gateway, 'capture_order', lose_provider_response)
    assert http.post('/capture', json={'order_id': order_id}).status_code == 502
    original = request_ref.get().to_dict()
    assert http.post('/capture', json={'order_id': order_id}).status_code == 409
    assert request_ref.get().to_dict() == original
