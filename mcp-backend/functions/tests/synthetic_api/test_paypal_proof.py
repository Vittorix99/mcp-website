"""Run the deployment probe through actual checkout handlers against the emulator."""
from datetime import timedelta
from pathlib import Path
import pytest
from config.firebase_config import db


@pytest.mark.parametrize('outcome', ['DECLINED', 'COMPLETED', 'DEFERRED'])
def test_sandbox_probe_contract(http, gateway, monkeypatch, outcome):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[4] / 'scripts/staging'))
    import paypal_sandbox as proof

    original = gateway.create_order
    order_id = 'SANDBOX0000000001'

    def create(request):
        result = original(request)
        gateway._orders[order_id] = gateway._orders.pop(result.payload['id'])
        result.payload['id'] = order_id
        return result

    def transport(method, url, expected, **kwargs):
        if url.startswith(proof.API + '/'):
            route = {'create_order_event': '/orders', 'capture_order_event': '/capture'}[url.split('/')[-1]]
            result = http.post(route, json=kwargs['json'])
            assert result.status_code in expected, result.get_json()
            return result.get_json()
        endpoint = proof.SANDBOX + '/v2/checkout/orders/' + order_id
        if method == 'POST' and url == endpoint + '/capture':
            assert outcome == 'DEFERRED'
            response = gateway.capture_order(order_id)
            gateway._captures[order_id]['status'] = 'CREATED'
            return response.payload
        if method == 'POST':
            assert url == endpoint + '/confirm-payment-source'
            if kwargs['json']['payment_source']['card']['name'] == 'CCREJECT-REFUSED':
                gateway.bad_field, gateway.bad_state = 'capture_status', 'DECLINED'
            return dict(id=order_id, status='APPROVED')
        assert method == 'GET' and url == endpoint
        return dict(gateway.get_order(order_id).payload, intent='CAPTURE')

    monkeypatch.setattr(gateway, 'create_order', create)
    monkeypatch.setattr(proof, 'request', transport)
    gateway.capture_net = '21.40'
    if outcome == 'DEFERRED':
        from api.public.event_payment_api import event_payment_service
        from services.payments import event_order_recovery_service as recovery

        worker = recovery.EventOrderRecoveryService(event_payment_service)

        def deliver_after_scheduler_delay(_):
            assert worker.verify_interrupted_checkout(order_id) == 'not_due'
            with monkeypatch.context() as due:
                due.setattr(recovery, 'MINIMUM_RECOVERY_AGE', timedelta())
                assert worker.verify_interrupted_checkout(order_id) == 'released'
                assert worker.verify_interrupted_checkout(order_id) == 'released'

        monkeypatch.setattr(proof, 'sleep', deliver_after_scheduler_delay)
        proof.scenario(db, {}, 'DECLINED', deferred=True)
    else:
        proof.scenario(db, {}, outcome)
    assert gateway.capture_calls == 1
    event_id = gateway._orders[order_id]['purchase_units'][0]['reference_id']
    assert db.document('events/' + event_id).get().to_dict()['status'] == 'ended'
