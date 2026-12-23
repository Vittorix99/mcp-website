"""Admin checkout reads against real isolated Firestore with simulated PayPal."""
from datetime import datetime, timedelta, timezone

from config.firebase_config import db
from services.payments import admin_checkout_service
from tests.synthetic_api.test_purchase_entrance_stats import create_order


def test_active_orders_exclude_expired_reservations_and_private_payload(http, sample, gateway):
    order_id = create_order(http, sample)
    params = {'view': 'active_orders', 'event_id': sample.event.id}
    with http.get('/recover-order', query_string=params) as response:
        assert response.status_code == 200
        payload = response.get_json()
    assert len(payload['orders']) == 1
    row = payload['orders'][0]
    assert row['order_id'] == order_id and row['hold_state'] == 'reserved'
    assert set(row) == {'order_id', 'order_status', 'hold_state', 'purchase_id', 'count', 'created_at'}
    order = db.document('orders/' + order_id).get()
    hold = db.document(f"event_capacity/{sample.event.id}/reservations/{order.get('capacityReservationId')}")
    hold.update({'expiresAt': datetime.now(timezone.utc) - timedelta(minutes=1)})
    assert http.get('/recover-order', query_string=params).get_json()['orders'] == []
    hold.update({'state': 'capturing'})
    assert http.get('/recover-order', query_string=params).get_json()['orders'][0]['hold_state'] == 'capturing'
    assert gateway.capture_calls == gateway.read_calls == 0


def test_checkout_admin_endpoints_require_login(http, sample):
    http.environ_base.pop('HTTP_AUTHORIZATION', None)
    assert http.get('/recover-order', query_string={'view': 'active_orders', 'event_id': sample.event.id}).status_code == 401
    assert http.get('/recover-order', query_string={'view': 'refund_preview', 'purchase_id': 'synthetic'}).status_code == 401


def test_refund_preview_verifies_capture_and_reports_admission_without_writes(http, sample, gateway, monkeypatch):
    monkeypatch.setattr(admin_checkout_service, 'build_paypal_gateway', lambda: gateway)
    order_id = create_order(http, sample)
    result = http.post('/capture', json={'order_id': order_id})
    assert result.status_code == 200, result.get_json()
    purchase_id = result.get_json()['purchase_id']
    purchase = db.document('purchases/' + purchase_id)
    member = sample.people[0]
    membership = db.document(f'memberships/{member.id}')
    membership.update({'renewals': [{'purchase_id': purchase_id}]})
    membership_before = membership.get()
    db.document(f'entrance_scans/{sample.event.id}/scans/{member.id}').set({'scanned_at': datetime.now(timezone.utc)})
    before = purchase.get()
    response = http.get('/recover-order', query_string={'view': 'refund_preview', 'purchase_id': purchase_id})
    assert response.status_code == 200, response.get_json()
    payload = response.get_json()
    assert payload['paypal_status'] == 'COMPLETED'
    assert payload['amount'] == '44.00' and payload['currency'] == 'EUR'
    assert payload['participants_count'] == len(sample.people)
    assert payload['checked_in_count'] == 1
    assert payload['membership_count'] == 1
    assert 'Verificare creazione o rinnovo della tessera prima del rimborso.' in payload['blockers']
    assert membership.get().update_time == membership_before.update_time
    assert 'Ci sono ingressi già registrati.' in payload['blockers']
    assert purchase.get().update_time == before.update_time
    assert gateway.capture_calls == gateway.read_calls == 1
    purchase.update({'status': 'REFUNDED', 'capture_status': 'REFUNDED'})
    response = http.get('/recover-order', query_string={'view': 'refund_preview', 'purchase_id': purchase_id})
    assert response.get_json()['paypal_status'] == 'not_checked'
    assert response.get_json()['blockers']
    assert gateway.read_calls == 1


def test_active_order_paypal_status_is_read_only_and_event_scoped(http, sample, gateway, monkeypatch):
    monkeypatch.setattr(admin_checkout_service, 'build_paypal_gateway', lambda: gateway)
    order_id = create_order(http, sample)
    order = db.document(f'orders/{order_id}')
    before = order.get()
    response = http.get('/recover-order', query_string={'view': 'active_orders', 'event_id': 'another-event', 'order_id': order_id})
    assert response.status_code == 404
    assert gateway.read_calls == 0
    response = http.get('/recover-order', query_string={'view': 'active_orders', 'event_id': sample.event.id, 'order_id': order_id})
    assert response.status_code == 200, response.get_json()
    assert response.get_json() == {'paypal_status': 'CREATED', 'capture_statuses': []}
    assert response.headers['Cache-Control'] == 'no-store'
    assert order.get().update_time == before.update_time
    assert gateway.read_calls == 1
    assert gateway.capture_calls == 0


def test_checkout_admin_requires_explicit_view_and_single_id(http, sample, gateway):
    assert http.get('/recover-order', query_string={'event_id': sample.event.id}).status_code == 400
    params = [('view', 'active_orders'), ('event_id', sample.event.id), ('event_id', 'other')]
    assert http.get('/recover-order', query_string=params).status_code == 400
    assert gateway.capture_calls == gateway.read_calls == 0
