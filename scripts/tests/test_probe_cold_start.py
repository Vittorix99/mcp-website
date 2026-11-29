import importlib.util
from pathlib import Path
from urllib.error import HTTPError

import pytest

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('probe_cold_start', ROOT / 'scripts/observability/probe_cold_start.py')
probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe)


def test_only_unauthenticated_gets_are_sent_twice_per_function():
    seen = []

    def opener(request, timeout):
        seen.append((request.get_method(), request.full_url, request.get_header('Authorization'), request.data))
        raise HTTPError(request.full_url, 401, 'no', {}, None)
    rows = probe.probe('demo-project', ['admin_get_all_events'], opener=opener)
    assert rows[0]['status'] == [401, 401] and rows[0]['function'] == 'admin_get_all_events'
    assert seen == [('GET', 'https://us-central1-demo-project.cloudfunctions.net/admin_get_all_events',
        'Bearer invalid-probe-token', None)] * 2


def test_anything_but_a_rejected_request_is_a_failure(monkeypatch):
    monkeypatch.setattr(probe, 'probe', lambda project, names: [
        dict(function=names[0], status=[200, 401], first_s=1.0, second_s=0.1)])
    assert probe.main(['--environment', 'staging', 'admin_get_all_events']) == 1
    with pytest.raises(SystemExit):
        probe.main(['--environment', 'staging', '../other'])
