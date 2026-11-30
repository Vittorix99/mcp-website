import ast
import importlib.util
import io
import json
from pathlib import Path
import re
from urllib.error import HTTPError

import pytest

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('apply_monitoring', ROOT / 'scripts/observability/apply_monitoring.py')
monitoring = importlib.util.module_from_spec(spec)
spec.loader.exec_module(monitoring)

PROJECT = 'mcp-website-dev-39539'
CHANNEL = f'projects/{PROJECT}/notificationChannels/123'
BACKEND = ROOT / 'mcp-backend/functions'
KEYS = {'http-5xx', 'out-of-memory', 'scheduled-job-failures', 'payment-failures', 'ticket-email-failures',
    'membership-email-failures', 'trigger-delivery-rejected'}


def _exports():
    tree = ast.parse((BACKEND / 'main.py').read_text())
    for node in tree.body:
        if isinstance(node, ast.Assign) and getattr(node.targets[0], 'id', '') == 'EXPORTS':
            return ast.literal_eval(node.value)
    raise AssertionError('EXPORTS not found')


def _log_filters():
    _, policies = monitoring.definitions(PROJECT)
    return {policy['userLabels']['mcp_key']: policy['conditions'][0]['conditionMatchedLog']['filter']
        for policy in policies if 'conditionMatchedLog' in policy['conditions'][0]}


def _quoted(log_filter, field):
    """Values compared with `field`, written as field="a" or field=("a" OR "b")."""
    values = []
    for single, group in re.findall(rf'{re.escape(field)}=(?:"([^"]*)"|\(([^)]*)\))', log_filter):
        values += [single] if single else re.findall(r'"([^"]*)"', group)
    return values


# --- definitions ---------------------------------------------------------

def test_every_required_alert_exists_once_with_a_runbook():
    _, policies = monitoring.definitions(PROJECT)
    assert sorted(policy['userLabels']['mcp_key'] for policy in policies) == sorted(KEYS)
    for policy in policies:
        assert policy['userLabels']['managed_by'] == 'mcp-monitoring'
        assert policy['displayName'].startswith('MCP - ') and policy['documentation']['content']
        assert len(policy['conditions']) == 1 and 'notificationChannels' not in policy
        log_match = 'conditionMatchedLog' in policy['conditions'][0]
        # The API requires a rate limit on log match policies and rejects it on metric ones.
        assert log_match == ('notificationRateLimit' in policy['alertStrategy'])


def test_definitions_hold_no_address_channel_or_fixed_project():
    for path in (ROOT / 'scripts/observability/monitoring').rglob('*.json'):
        text = path.read_text()
        assert not re.search(r'[\w.+-]+@[\w-]+\.\w+', text), path
        assert 'notificationChannels' not in text and 'mcp-website' not in text, path


def test_5xx_alert_is_count_based_per_service():
    _, policies = monitoring.definitions(PROJECT)
    threshold = next(policy for policy in policies if policy['userLabels']['mcp_key'] == 'http-5xx'
        )['conditions'][0]['conditionThreshold']
    assert 'response_code_class="5xx"' in threshold['filter']
    assert threshold['comparison'] == 'COMPARISON_GT' and threshold['thresholdValue'] == 0
    assert threshold['aggregations'] == [{'alignmentPeriod': '900s', 'perSeriesAligner': 'ALIGN_DELTA',
        'crossSeriesReducer': 'REDUCE_SUM', 'groupByFields': ['resource.label.service_name']}]


def test_filters_name_only_deployed_functions():
    functions = {name for names in _exports().values() for name in names}
    for key, log_filter in _log_filters().items():
        for name in _quoted(log_filter, 'jsonPayload.function'):
            assert name in functions, (key, name)
        for service in _quoted(log_filter, 'resource.labels.service_name'):
            assert service.replace('-', '_') in functions, (key, service)
    dashboard, _ = monitoring.definitions(PROJECT)
    regexes = re.findall(r'full_match\(\\"([^\\]*)\\"\)', json.dumps(dashboard))
    assert len(regexes) == 2
    for alternative in (item for regex in regexes for item in regex.split('|')):
        assert any(re.fullmatch(alternative, name.replace('_', '-')) for name in functions), alternative


def test_every_firestore_trigger_is_watched_for_rejected_delivery():
    triggers = set()
    for module, names in _exports().items():
        if module.startswith('triggers.'):
            source = (BACKEND / f'{module.replace(".", "/")}.py').read_text()
            for name in names:
                decorators = source.split(f'def {name}(')[0].rsplit('\n\n\n', 1)[-1]
                if 'on_document_' in decorators:
                    triggers.add(name.replace('_', '-'))
    watched = set(_quoted(_log_filters()['trigger-delivery-rejected'], 'resource.labels.service_name'))
    assert len(triggers) == 8 and watched == triggers


def test_matched_log_messages_still_exist_in_the_backend():
    # Production writes logger messages without level or logger name, so alerts match their text,
    # which arrives as textPayload (jsonPayload.message for structured entries): both must carry the same patterns.
    sources = '\n'.join(path.read_text() for folder in ('services', 'triggers')
        for path in (BACKEND / folder).rglob('*.py'))
    patterns = []
    for log_filter in _log_filters().values():
        structured = re.findall(r'jsonPayload\.message=~"([^"]*)"', log_filter)
        assert re.findall(r'textPayload=~"([^"]*)"', log_filter) == structured
        patterns += structured
    assert len(patterns) == 4
    for message in (item for pattern in patterns for item in pattern.split('|')):
        call = re.search(rf'(?:logger|logging)\.(\w+)\(\s*f?"[^"]*{re.escape(message)}', sources)
        assert call, message
        assert call.group(1) in {'warning', 'error', 'exception', 'critical'}, f'{message} is dropped in production'


def test_payment_alert_covers_paypal_failures_and_failed_order_requests():
    payment = _log_filters()['payment-failures']
    assert 'jsonPayload.provider="paypal" AND jsonPayload.outcome!="success"' in payment
    assert ('jsonPayload.function="capture_order_event" AND jsonPayload.status_code>=400 AND '
            'jsonPayload.status_code!=404 AND jsonPayload.status_code!=405') in payment
    assert 'jsonPayload.function=("create_order_event" OR "recover_order_event") AND jsonPayload.status_code>=500' in payment


def test_matched_structured_fields_are_the_emitted_ones():
    emitted = (BACKEND / 'utils/http_observability.py').read_text()
    providers = (BACKEND / 'clients/mailersend_client.py').read_text() + (
        BACKEND / 'services/payments/paypal_gateway.py').read_text()
    for log_filter in _log_filters().values():
        for event in _quoted(log_filter, 'jsonPayload.event'):
            assert f'"event": "{event}"' in emitted
        for provider in _quoted(log_filter, 'jsonPayload.provider'):
            assert f'"{provider}"' in providers
        for field in re.findall(r'jsonPayload\.(\w+)', log_filter):
            assert field == 'message' or f'"{field}":' in emitted, field


def test_email_alerts_split_every_mail_failure_between_them():
    filters = _log_filters()
    membership = set(_quoted(filters['membership-email-failures'], 'resource.labels.service_name'))
    excluded = re.search(r'AND NOT resource\.labels\.service_name=\(([^)]*)\)', filters['ticket-email-failures'])
    assert set(re.findall(r'"([^"]*)"', excluded.group(1))) == membership


def test_dashboard_shows_the_same_entries_the_log_alerts_match():
    dashboard, _ = monitoring.definitions(PROJECT)
    panels = [widget['logsPanel'] for widget in dashboard['gridLayout']['widgets'] if 'logsPanel' in widget]
    assert set(_log_filters().values()) <= {panel['filter'] for panel in panels}
    assert all(panel['resourceNames'] == [f'projects/{PROJECT}'] for panel in panels)


# --- script ----------------------------------------------------------------

class FakeCloud:
    def __init__(self, policies=(), dashboards=(), channel_status=200):
        self.policies, self.dashboards, self.channel_status = list(policies), list(dashboards), channel_status
        self.calls = []

    def __call__(self, request, timeout):
        method, url = request.get_method(), request.full_url
        body = json.loads(request.data) if request.data else None
        self.calls.append((method, url, body))
        assert request.get_header('Authorization') == 'Bearer fake-token'
        if '/notificationChannels/' in url:
            if self.channel_status != 200:
                raise HTTPError(url, self.channel_status, 'no', {}, io.BytesIO(b'{"error":{"message":"not found"}}'))
            payload = {}
        elif method != 'GET':
            payload = {}
        elif '/dashboards' in url:
            payload = {'dashboards': self.dashboards}
        else:  # Two pages, to prove the listing follows the token.
            payload = ({'alertPolicies': self.policies} if 'pageToken=next' in url else {'nextPageToken': 'next'})
        return io.BytesIO(json.dumps(payload).encode())

    def writes(self):
        return [call for call in self.calls if call[0] != 'GET']


def run(cloud, *extra):
    return monitoring.main(['--project', PROJECT, *extra], opener=cloud, token=lambda: 'fake-token')


def test_dry_run_is_the_default_and_never_asks_for_a_token(capsys):
    def forbidden(*args, **kwargs):
        raise AssertionError('dry run touched the cloud')
    assert monitoring.main(['--project', PROJECT], opener=forbidden, token=forbidden) == 0
    output = capsys.readouterr().out
    assert 'Dry run' in output and all(key in output for key in KEYS)


@pytest.mark.parametrize('arguments', [
    [],
    ['--project', 'someone-else', '--apply', '--notification-channel', CHANNEL],
    ['--project', PROJECT, '--apply'],
    ['--project', PROJECT, '--apply', '--only', 'alerts'],
    ['--project', PROJECT, '--apply', '--notification-channel', 'someone@example.test'],
    ['--project', PROJECT, '--apply', '--notification-channel', 'projects/mcp-website-2a1ad/notificationChannels/1'],
    ['--project', PROJECT, '--apply', '--check', '--notification-channel', CHANNEL],
])
def test_unsafe_arguments_stop_before_any_request(arguments):
    def forbidden(*args, **kwargs):
        raise AssertionError('request sent')
    with pytest.raises(SystemExit) as stopped:
        monitoring.main(arguments, opener=forbidden, token=forbidden)
    assert stopped.value.code == 2


def test_first_apply_creates_everything_after_all_lookups():
    cloud = FakeCloud()
    assert run(cloud, '--apply', '--notification-channel', CHANNEL) == 0
    methods = [method for method, _url, _body in cloud.calls]
    assert methods == ['GET'] * 4 + ['POST'] * 8
    dashboard, *policies = [body for _method, _url, body in cloud.writes()]
    assert dashboard['displayName'] == 'MCP - Operazioni'
    assert {policy['userLabels']['mcp_key'] for policy in policies} == KEYS
    assert all(policy['notificationChannels'] == [CHANNEL] for policy in policies)


def test_second_apply_updates_in_place_and_leaves_enabled_state_alone():
    _, policies = monitoring.definitions(PROJECT)
    existing = [{'name': f'projects/{PROJECT}/alertPolicies/{index}', 'enabled': False,
        'userLabels': policy['userLabels'], 'conditions': [{'name': f'c{index}'}]}
        for index, policy in enumerate(policies)]
    unrelated = {'name': 'projects/x/alertPolicies/manual', 'userLabels': {'mcp_key': 'http-5xx'}}
    cloud = FakeCloud(existing + [unrelated], [{'name': f'projects/{PROJECT}/dashboards/abc', 'etag': 'e1',
        'displayName': 'MCP - Operazioni'}])
    assert run(cloud, '--apply', '--notification-channel', CHANNEL) == 0
    writes = cloud.writes()
    assert [method for method, _url, _body in writes] == ['PATCH'] * 8
    assert writes[0][1].endswith('/dashboards/abc') and writes[0][2]['etag'] == 'e1'
    for index, (_method, url, body) in enumerate(writes[1:]):
        assert f'/alertPolicies/{index}?updateMask=' in url and 'enabled' not in url and 'enabled' not in body
        assert body['conditions'][0]['name'] == f'c{index}'
    assert not any('manual' in url for _method, url, _body in writes)


def test_duplicates_abort_without_writing(capsys):
    _, policies = monitoring.definitions(PROJECT)
    twin = {'name': 'a', 'userLabels': policies[-1]['userLabels'], 'conditions': []}
    cloud = FakeCloud([twin, dict(twin, name='b')])
    assert run(cloud, '--apply', '--notification-channel', CHANNEL) == 1
    assert not cloud.writes() and 'duplicates' in capsys.readouterr().err


def test_missing_channel_aborts_without_writing(capsys):
    cloud = FakeCloud(channel_status=404)
    assert run(cloud, '--apply', '--notification-channel', CHANNEL) == 1
    assert not cloud.writes() and 'HTTP 404' in capsys.readouterr().err


def test_dashboard_only_needs_no_channel_and_writes_no_alert():
    cloud = FakeCloud()
    assert run(cloud, '--apply', '--only', 'dashboard') == 0
    assert [(method, url.rsplit('/', 1)[-1]) for method, url, _body in cloud.writes()] == [('POST', 'dashboards')]


def test_channel_listing_never_prints_addresses(capsys):
    def opener(request, timeout):
        assert request.get_method() == 'GET'
        return io.BytesIO(json.dumps({'notificationChannels': [{'name': CHANNEL, 'type': 'email',
            'displayName': 'owner@example.test', 'labels': {'email_address': 'owner@example.test'}}]}).encode())
    assert run(opener, '--list-channels') == 0
    assert capsys.readouterr().out == f'{CHANNEL}  email\n'


def test_check_only_reads(capsys):
    cloud = FakeCloud()

    def opener(request, timeout):
        if request.full_url == monitoring.LOG_ENTRIES:
            assert request.get_method() == 'POST'
            cloud.calls.append(('LIST', request.full_url, json.loads(request.data)))
            return io.BytesIO(b'{"entries": [{}, {}]}')
        assert request.get_method() == 'GET' and '/timeSeries?' in request.full_url
        return io.BytesIO(b'{}')
    assert run(opener, '--check') == 0
    assert len(cloud.calls) == len(_log_filters())
    assert all(body['resourceNames'] == [f'projects/{PROJECT}'] and body['filter'].startswith('timestamp>=')
        for _method, _url, body in cloud.calls)
    assert '2 entries in 30 days' in capsys.readouterr().out
