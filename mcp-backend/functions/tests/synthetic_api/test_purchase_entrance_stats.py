"""Matrix slice: HTTP handlers + real emulator repositories; admin auth is simulated.

Financial expected values below are literals, not computed by app analytics.
No test claims real PayPal, deployed HTTP transport, triggers or JWT verification.
"""
from datetime import timedelta
from types import SimpleNamespace

import pytest
from google.cloud.firestore import DELETE_FIELD
from paypalserversdk.exceptions.api_exception import ApiException

from config.firebase_config import db
from api.public import event_payment_api
from services.core.analytics_snapshot_service import AnalyticsSnapshotService
from services.payments.paypal_gateway import PayPalGatewayResponse


# Keep scenarios independent: a production status omission must not remove a test.
INVALID_PURCHASE_STATES = ('FAILED', 'CANCELLED', 'VOIDED', 'REFUNDED', 'DECLINED', 'ERROR')


def get(http, route, event_id):
    response = http.get(route, query_string={'event_id': event_id})
    assert response.status_code == 200, response.get_json()
    return response.get_json()


def assert_revenue(http, event_id, gross, net, fee, tickets):
    result = get(http, '/revenue', event_id)
    assert (result['totalGross'], result['totalNet'], result['paypalFees']) == (gross, net, fee)
    funnel = get(http, '/funnel', event_id)
    assert funnel['ticketsSold'] == tickets
    return funnel


def order_payload(sample):
    return {'cart': [{'eventId': sample.event.id, 'participants': [
        {'name': m.name, 'surname': m.surname, 'email': m.email, 'phone': m.phone, 'birthdate': m.birthdate}
        for m in sample.people]}]}


def create_order(http, sample):
    response = http.post('/orders', json=order_payload(sample))
    assert response.status_code == 201, response.get_json()
    return response.get_json()['id']


def scan_token(http, event_id):
    response = http.post('/scanner-token', json={'event_id': event_id})
    assert response.status_code == 201, response.get_json()
    return response.get_json()['token']


def test_group_checkout_capture_retry_and_snapshot_have_exact_totals(http, sample, gateway):
    """PAY-01/02/06, PAR-05, STA-02/04/13: 1 order != 2 tickets."""
    order_id = create_order(http, sample)
    assert list(db.collection('purchases').stream()) == []
    assert list(db.collection(f'participants/{sample.event.id}/participants_event').stream()) == []
    capture = http.post('/capture', json={'order_id': order_id})
    assert capture.status_code == 200, capture.get_json()
    purchase_id = capture.get_json()['purchase_id']
    assert_revenue(http, sample.event.id, 44, 42.5, 1.5, 2)
    retry = http.post('/capture', json={'order_id': order_id})
    assert retry.status_code == 200
    assert retry.get_json()['purchase_id'] == purchase_id
    assert gateway.capture_calls == 1
    assert len(list(db.collection('purchases').stream())) == 1
    assert len(list(db.collection(f'participants/{sample.event.id}/participants_event').stream())) == 2
    assert_revenue(http, sample.event.id, 44, 42.5, 1.5, 2)
    response = http.get('/general')
    assert response.status_code == 200, response.get_json()
    general = response.get_json()
    assert general['total_purchases'] == 1
    assert general['total_gross_amount'] == '44.00'
    # No deployed triggers in this session: explicitly rebuild, then read via the handler.
    AnalyticsSnapshotService().rebuild_event_snapshot(sample.event.id)
    snapshot = get(http, '/snapshot', sample.event.id)
    assert snapshot['kpis']['participants'] == 2
    assert snapshot['kpis']['revenue_gross'] == 44
    assert snapshot['kpis']['revenue_net'] == 42.5


@pytest.mark.parametrize('state', INVALID_PURCHASE_STATES)
def test_status_changes_exclude_revenue_and_restore_without_deleting_participants(http, completed, state):
    """PAY-03/04/14, STA-05: all 6 invalid statuses via the admin API."""
    assert_revenue(http, completed.event.id, 44, 42.5, 1.5, 2)
    response = http.post('/purchase-status', json={'purchase_id': completed.purchase.id, 'status': state})
    assert response.status_code == 200, response.get_json()
    assert_revenue(http, completed.event.id, 0, 0, 0, 0)
    assert len(list(db.collection(f'participants/{completed.event.id}/participants_event').stream())) == 2
    assert http.get('/general').get_json()['total_purchases'] == 0
    AnalyticsSnapshotService().rebuild_event_snapshot(completed.event.id)
    assert get(http, '/snapshot', completed.event.id)['kpis']['revenue_gross'] == 0
    restored = http.post('/purchase-status', json={'purchase_id': completed.purchase.id, 'status': 'COMPLETED'})
    assert restored.status_code == 200
    assert_revenue(http, completed.event.id, 44, 42.5, 1.5, 2)


@pytest.mark.parametrize('state', INVALID_PURCHASE_STATES)
def test_capture_only_bad_state_is_excluded_from_general_and_event_statistics(http, completed, state):
    """PAY-03, STA-03, Q-04: a rejected capture contributes no online revenue."""
    db.document('purchases/' + completed.purchase.id).update({'capture_status': state})
    assert_revenue(http, completed.event.id, 0, 0, 0, 0)
    general = http.get('/general').get_json()
    assert general['total_purchases'] == 0
    assert general['total_gross_amount'] == '0.00'
    assert len(list(db.collection(f'participants/{completed.event.id}/participants_event').stream())) == 2


@pytest.mark.parametrize('field', ['status', 'capture_status'])
@pytest.mark.parametrize('state', ['PENDING','CREATED','APPROVED','UNKNOWN','',None,'missing'])
def test_unconfirmed_purchase_is_excluded_and_rebuilds_preserve_source_documents(http, completed, field, state):
    purchase = db.document('purchases/' + completed.purchase.id)
    purchase.update({field:DELETE_FIELD if state == 'missing' else state})
    before_purchase = purchase.get().to_dict()
    participants = db.collection(f'participants/{completed.event.id}/participants_event')
    before_participants = {row.id:row.to_dict() for row in participants.stream()}
    assert_revenue(http, completed.event.id, 0, 0, 0, 0)
    response = http.get('/general')
    assert response.status_code == 200, response.get_json()
    general = response.get_json()
    assert (general['total_purchases'],general['total_gross_amount'],general['total_net_amount']) == (0,'0.00','0.00')
    snapshots = AnalyticsSnapshotService()
    for _ in range(2):
        snapshots.rebuild_event_snapshot(completed.event.id)
        event = get(http, '/snapshot', completed.event.id)
        assert (event['kpis']['revenue_gross'],event['kpis']['revenue_net'],event['kpis']['participants']) == (0,0,2)
        assert snapshots.rebuild_global_snapshot()['kpis']['avg_unit_payment'] == 0
        dashboard = snapshots.rebuild_dashboard_snapshot()
        assert dashboard['kpis']['total_revenue_net'] == 0
        assert dashboard['kpis']['unique_participants'] == 2
    assert purchase.get().to_dict() == before_purchase
    assert {row.id:row.to_dict() for row in participants.stream()} == before_participants
    assert not list(db.collection(f'entrance_scans/{completed.event.id}/scans').stream())
    purchase.update({'status':'COMPLETED','capture_status':'COMPLETED'})
    assert_revenue(http, completed.event.id, 44, 42.5, 1.5, 2)
    restored = http.get('/general').get_json()
    assert (restored['total_purchases'],restored['total_gross_amount']) == (1,'44.00')
    assert snapshots.rebuild_event_snapshot(completed.event.id)['kpis']['revenue_gross'] == 44
    assert snapshots.rebuild_global_snapshot()['kpis']['avg_unit_payment'] == 22
    assert snapshots.rebuild_dashboard_snapshot()['kpis']['total_revenue_net'] == 42.5


@pytest.mark.parametrize(('field', 'state'), [
    ('status', 'DECLINED'), ('capture_status', 'DECLINED'), ('capture_status', 'PENDING'),
])
def test_provider_rejection_does_not_create_purchase_or_participants(http, sample, gateway, field, state):
    """PAY-05: invalid provider completion, without calling an actual provider."""
    order_id = create_order(http, sample)
    gateway.bad_field, gateway.bad_state = field, state
    result = http.post('/capture', json={'order_id': order_id})
    assert result.status_code == 400, result.get_json()
    if (field, state) == ('capture_status', 'DECLINED'):
        assert result.get_json() == {
            'error': 'payment_declined',
            'messages': ['Pagamento rifiutato, prova un altro metodo.'],
        }
    else:
        assert result.get_json()['error'] != 'payment_declined'
    assert not list(db.collection('purchases').stream())
    assert not list(db.collection(f'participants/{sample.event.id}/participants_event').stream())
    assert db.document('orders/' + order_id).get().to_dict()['captured'] is False
    assert_revenue(http, sample.event.id, 0, 0, 0, 0)


def test_first_scan_duplicate_manual_entry_undo_and_reentry(http, completed):
    """QR-03/04/07, STA-10: +1,0,+1,-1,+1 entrances; revenues unchanged."""
    token = scan_token(http, completed.event.id)
    first = http.post('/scan', json={'scan_token': token, 'membership_id': completed.people[0].id})
    assert first.status_code == 200
    assert first.get_json()['result'] == 'valid'
    assert first.get_json()['entered_count'] == 1
    duplicate = http.post('/scan', json={'scan_token': token, 'membership_id': completed.people[0].id})
    assert duplicate.get_json()['result'] == 'already_scanned'
    assert duplicate.get_json()['entered_count'] == 1
    member = completed.people[1].id
    for entered, expected_result, count in [(True, 'entered', 2), (True, 'already_entered', 2),
                                            (False, 'undone', 1), (True, 'entered', 2)]:
        result = http.post('/manual-entry', json={'event_id': completed.event.id, 'membership_id': member, 'entered': entered})
        assert result.status_code == 200
        assert result.get_json()['result'] == expected_result
        assert result.get_json()['entered_count'] == count
    funnel = assert_revenue(http, completed.event.id, 44, 42.5, 1.5, 2)
    assert (funnel['enteredFlag'], funnel['scanned']) == (2, 2)
    assert funnel['showRatePct'] == 100
    assert len(list(db.collection(f'entrance_scans/{completed.event.id}/scans').stream())) == 2


@pytest.mark.parametrize('reason', ['token_missing', 'token_expired', 'token_inactive', 'member_missing', 'member_invalid', 'not_registered'])
def test_scan_rejections_never_create_an_entrance(http, completed, reason):
    """QR-02/05/06: HTTP 200 business rejections are not successful entrances."""
    token = scan_token(http, completed.event.id)
    member_id = completed.people[0].id
    expected = 'invalid_token'
    if reason == 'token_missing':
        token = 'missing'
    elif reason == 'token_expired':
        db.document('scan_tokens/' + token).update({'expires_at': completed.now - timedelta(seconds=1)})
    elif reason == 'token_inactive':
        db.document('scan_tokens/' + token).update({'is_active': False})
    elif reason == 'member_missing':
        member_id, expected = 'missing-synthetic-member', 'invalid_member_not_found'
    elif reason == 'member_invalid':
        db.document('memberships/' + member_id).update({'subscription_valid': False})
        expected = 'invalid_membership'
    elif reason == 'not_registered':
        db.document(f'participants/{completed.event.id}/participants_event/{member_id}').delete()
        expected = 'invalid_no_purchase'
    result = http.post('/scan', json={'scan_token': token, 'membership_id': member_id})
    assert result.status_code == 200
    assert result.get_json()['result'] == expected
    assert not list(db.collection(f'entrance_scans/{completed.event.id}/scans').stream())
    funnel = assert_revenue(http, completed.event.id, 44, 42.5, 1.5, 2)
    assert (funnel['enteredFlag'], funnel['scanned']) == (0, 0)


def test_zero_revenue_and_zero_capacity_do_not_produce_invalid_statistics(http, sample):
    """EVT-05, STA-07: empty event and denominator zero."""
    db.document('events/' + sample.event.id).update({'maxParticipants': 0})
    funnel = assert_revenue(http, sample.event.id, 0, 0, 0, 0)
    assert funnel['fillRatePct'] == funnel['showRatePct'] == funnel['scanCoveragePct'] == 0
    AnalyticsSnapshotService().rebuild_event_snapshot(sample.event.id)
    snapshot = get(http, '/snapshot', sample.event.id)
    assert snapshot['kpis']['avg_unit_payment'] == snapshot['kpis']['fill_rate'] == 0


@pytest.mark.parametrize('stage,expected_status,purchases', [
    ('save_purchase', 'PAYMENT_CAPTURED', 0),
    ('handle_event_participants', 'PURCHASE_CREATED', 1),
])
def test_provisioning_failure_preserves_capture_and_retry_does_not_recapture(
        http, sample, gateway, monkeypatch, stage, expected_status, purchases):
    """PAY-07/08: retain facts before/after purchase creation, without auto-recovery."""
    order_id = create_order(http, sample)

    def fail_provisioning(*args, **kwargs):
        raise RuntimeError('Synthetic local provisioning failure')

    with monkeypatch.context() as patch:
        patch.setattr(event_payment_api.event_payment_service, stage, fail_provisioning)
        response = http.post('/capture', json={'order_id': order_id})
    assert response.status_code == 500, response.get_json()
    order = db.document('orders/' + order_id).get().to_dict()
    assert order['captured'] is True
    assert order['orderStatus'] == expected_status
    assert order['payment_method'] == 'paypal'
    purchase_rows = list(db.collection('purchases').stream())
    assert len(purchase_rows) == purchases
    assert order.get('purchase_id') == (purchase_rows[0].id if purchases else None)
    assert not list(db.collection(f'participants/{sample.event.id}/participants_event').stream())
    # A persisted completed purchase contributes revenue even before participants exist.
    assert_revenue(http, sample.event.id, 44 if purchases else 0,
                   42.5 if purchases else 0, 1.5 if purchases else 0, 2 if purchases else 0)
    retry = http.post('/capture', json={'order_id': order_id})
    assert retry.status_code == 409, retry.get_json()
    assert retry.get_json()['code'] == 'ORDER_PROVISIONING_INCOMPLETE'
    assert retry.get_json()['purchase_id'] == order.get('purchase_id')
    assert gateway.capture_calls == 1
    assert db.document('orders/' + order_id).get().to_dict() == order
    assert [row.to_dict() for row in db.collection('purchases').stream()] == [row.to_dict() for row in purchase_rows]
    assert not list(db.collection(f'participants/{sample.event.id}/participants_event').stream())


@pytest.mark.parametrize('operation', ['create', 'capture'])
@pytest.mark.parametrize('failure', ['http', 'sdk'])
def test_provider_errors_return_502_without_provisioning(http, sample, gateway, operation, failure):
    """PAY-08: HTTP errors and SDK exceptions pass through the real service boundary."""
    order_id = create_order(http, sample) if operation == 'capture' else None
    before = list(db.collection('orders').stream())
    error = (PayPalGatewayResponse(503, {'error': 'Synthetic provider unavailable'})
             if failure == 'http' else ApiException('Synthetic SDK failure', SimpleNamespace(status_code=503)))
    setattr(gateway, operation + '_result', error)
    response = (http.post('/capture', json={'order_id': order_id}) if order_id
                else http.post('/orders', json=order_payload(sample)))
    assert response.status_code == 502, response.get_json()
    expected_orders = [row.to_dict() for row in before]
    if operation == 'capture':
        expected_orders[0]['captureStarted'] = True
        pending = db.document('checkout_recovery_requests/' + order_id).get().to_dict()
        assert pending['captureStartedAt'].tzinfo is not None
        expected_orders[0]['captureStartedAt'] = pending['captureStartedAt']
    else:
        assert not list(db.collection('checkout_recovery_requests').stream())
    assert [row.to_dict() for row in db.collection('orders').stream()] == expected_orders
    assert gateway.create_calls == 1
    assert gateway.capture_calls == (1 if operation == 'capture' else 0)
    assert not list(db.collection('purchases').stream())
    assert not list(db.collection(f'participants/{sample.event.id}/participants_event').stream())
    assert_revenue(http, sample.event.id, 0, 0, 0, 0)


def test_create_without_provider_order_id_does_not_persist_order(http, sample, gateway):
    """PAY-08: successful HTTP status without an order ID is not a successful create."""
    gateway.create_result = PayPalGatewayResponse(201, {'status': 'CREATED'})
    response = http.post('/orders', json=order_payload(sample))
    assert response.status_code == 502, response.get_json()
    assert gateway.create_calls == 1
    assert gateway.capture_calls == 0
    assert not list(db.collection('orders').stream())
    assert not list(db.collection('purchases').stream())
    assert not list(db.collection(f'participants/{sample.event.id}/participants_event').stream())
    assert_revenue(http, sample.event.id, 0, 0, 0, 0)


def test_capture_without_capture_id_is_rejected_without_provisioning(http, sample, gateway):
    """PAY-05: completed status alone is insufficient without capture identity."""
    order_id = create_order(http, sample)
    gateway.missing_capture_id = True
    response = http.post('/capture', json={'order_id': order_id})
    assert response.status_code == 400, response.get_json()
    assert gateway.capture_calls == 1
    assert db.document('orders/' + order_id).get().to_dict()['captured'] is False
    assert not list(db.collection('purchases').stream())
    assert not list(db.collection(f'participants/{sample.event.id}/participants_event').stream())
    assert_revenue(http, sample.event.id, 0, 0, 0, 0)


@pytest.mark.parametrize('gross,net,accepted', [
    ('43.98', '42.48', False), ('43.99', '42.49', True),
    ('44.01', '42.51', True), ('44.02', '42.52', False),
])
def test_capture_amount_tolerance_preserves_capture_and_prevents_second_charge(
        http, sample, gateway, gross, net, accepted):
    """PAY-09: explicit +/- one-cent and two-cent cases against an order of 44.00."""
    order_id = create_order(http, sample)
    gateway.capture_amount = (gross, net)
    response = http.post('/capture', json={'order_id': order_id})
    assert response.status_code == (200 if accepted else 400), response.get_json()
    order = db.document('orders/' + order_id).get().to_dict()
    assert order['captured'] is True
    assert order['orderStatus'] == ('COMPLETED' if accepted else 'PAYMENT_CAPTURED')
    purchases = list(db.collection('purchases').stream())
    participants = list(db.collection(f'participants/{sample.event.id}/participants_event').stream())
    assert len(purchases) == (1 if accepted else 0)
    assert len(participants) == (2 if accepted else 0)
    if accepted:
        assert order['purchase_id'] == response.get_json()['purchase_id'] == purchases[0].id
        assert_revenue(http, sample.event.id, float(gross), float(net), 1.5, 2)
    else:
        assert order.get('purchase_id') is None
        assert_revenue(http, sample.event.id, 0, 0, 0, 0)
    retry = http.post('/capture', json={'order_id': order_id})
    assert retry.status_code == (200 if accepted else 409), retry.get_json()
    if accepted:
        assert retry.get_json()['purchase_id'] == order['purchase_id']
    else:
        assert retry.get_json()['code'] == 'ORDER_PROVISIONING_INCOMPLETE'
    assert gateway.capture_calls == 1
    assert db.document('orders/' + order_id).get().to_dict() == order
    assert len(list(db.collection('purchases').stream())) == len(purchases)
    assert len(list(db.collection(f'participants/{sample.event.id}/participants_event').stream())) == len(participants)
