"""Cloud Tasks contract without sending any network requests."""
import base64
from datetime import datetime, timezone
import json
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from flask import Flask, request

from services.payments import checkout_recovery_tasks as tasks
from triggers import checkout_recovery_trigger as handlers


TARGET = 'https://check-interrupted-checkout-probe-uc.a.run.app'
START = datetime(2026, 12, 22, 14, tzinfo=timezone.utc)


def test_tasks_are_deterministic_delayed_and_authenticated(monkeypatch):
    session = Mock()
    monkeypatch.setattr(tasks.google.auth, 'default', lambda **_: ('credentials', None))
    monkeypatch.setattr(tasks, 'AuthorizedSession', lambda _: session)
    session.__enter__ = Mock(return_value=session)
    session.__exit__ = Mock(return_value=None)
    session.post.side_effect = [SimpleNamespace(status_code=200), SimpleNamespace(status_code=502)]
    with pytest.raises(RuntimeError, match='HTTP 502'):
        tasks.enqueue_recovery_checks('staging', 'us-central1', TARGET, 'ORDER-1', START)
    first = session.post.call_args_list[0].kwargs['json']['task']['name']

    session.reset_mock()
    session.post.side_effect = [SimpleNamespace(status_code=409)] + [SimpleNamespace(status_code=200)] * 3
    tasks.enqueue_recovery_checks('staging', 'us-central1', TARGET, 'ORDER-1', START)
    calls = [call.kwargs['json']['task'] for call in session.post.call_args_list]
    assert calls[0]['name'] == first
    assert len({call['name'] for call in calls}) == 4
    for index, call in enumerate(calls):
        assert (datetime.fromisoformat(call['scheduleTime'].replace('Z', '+00:00')) - START).total_seconds() == tasks.CHECK_DELAYS[index]
        http = call['httpRequest']
        assert http['url'] == TARGET
        assert http['oidcToken'] == {'serviceAccountEmail': 'checkout-task-invoker@staging.iam.gserviceaccount.com', 'audience': TARGET}
        assert json.loads(base64.b64decode(http['body'])) == {'orderId': 'ORDER-1', 'check': index}


@pytest.mark.parametrize('result, expected', [('not_due', 503), ('uncertain', 204), ('complete', 204)])
def test_private_worker_acknowledges_only_a_due_check(monkeypatch, result, expected):
    service = Mock()
    service.verify_interrupted_checkout.return_value = result
    monkeypatch.setattr(handlers, 'EventOrderRecoveryService', lambda: service)
    app = Flask(__name__)
    with app.test_request_context('/', method='POST', json={'orderId': 'ORDER-1', 'check': 0}):
        assert handlers.check_interrupted_checkout(request)[1] == expected
    service.verify_interrupted_checkout.assert_called_once_with('ORDER-1')


def test_worker_declaration_is_private():
    endpoint = handlers.check_interrupted_checkout.__firebase_endpoint__
    project = handlers.get_runtime_policy().firebase.project_id
    assert endpoint.httpsTrigger['invoker'] == [f'checkout-task-invoker@{project}.iam.gserviceaccount.com']


def test_dispatcher_manifest_enables_retry_for_the_pinned_sdk():
    assert handlers.enqueue_checkout_recovery.__firebase_endpoint__.eventTrigger['retry'] is True
