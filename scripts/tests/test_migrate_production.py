"""Offline production-migration boundaries; no owner credentials, cloud calls or deployment."""
import json
from pathlib import Path
import sys

import pytest
from test_deployment_release import inputs

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts/deployment'))
import migrate_production as migrate  # noqa: E402

PROJECT = 'mcp-website-2a1ad'
ENDPOINTS = [dict(id='get_event', kind='http'), dict(id='on_member', kind='event'), dict(id='nightly', kind='schedule'),
             dict(id='deployment_health', kind='http'), dict(id='recover_order_event', kind='http')]
NEW = migrate.NEW_FUNCTIONS


def environment():
    return {**inputs('production'),
        'WIF_PROVIDER': 'projects/407185703168/locations/global/workloadIdentityPools/github-actions/providers/main-release',
        'BOOTSTRAP_APPROVED_SHA': 'a' * 40, 'BOOTSTRAP_OPERATOR_EMAIL': 'owner@example.com'}


def manifest_for(env=None, endpoints=ENDPOINTS):
    return migrate.prepare(env or {key: value for key, value in environment().items() if not key.startswith('GITHUB_')},
        endpoints)


def row(manifest, name, kind='python_codebase', *, build=True, runtime=True):
    ids = manifest['identities']
    return dict(name=f"projects/{PROJECT}/locations/us-central1/functions/{name}", labels={'firebase-functions-codebase': kind},
        buildConfig={'serviceAccount': f"projects/{PROJECT}/serviceAccounts/" + ids['BUILD_SERVICE_ACCOUNT']} if build else {},
        serviceConfig={'serviceAccountEmail': ids['RUNTIME_SERVICE_ACCOUNT'] if kind == 'python_codebase'
                       else ids['WEB_RUNTIME_SERVICE_ACCOUNT']} if runtime else {})


def live(manifest, python=None, site=1, legacy=('app',)):
    python = [e['id'] for e in ENDPOINTS if e['id'] not in NEW] if python is None else python
    rows = [row(manifest, name) for name in python]
    rows += [row(manifest, f'ssrsite{i}', 'firebase-frameworks-' + PROJECT) for i in range(site)]
    rows += [row(manifest, name, 'js_codebase') for name in legacy]
    return rows


HOSTING = {'releases': [{'type': 'DEPLOY'}]}


def test_prepare_is_public_only_and_names_the_functions_to_create():
    manifest = manifest_for()
    assert manifest['environment'] == 'production' and manifest['project'] == PROJECT
    assert manifest['bootstrap'] == dict(operator='owner@example.com', endpoints=ENDPOINTS, create=NEW)
    for update in [dict(BOOTSTRAP_OPERATOR_EMAIL=''), dict(BOOTSTRAP_APPROVED_SHA='main'), dict(CI='true'),
                   dict(GOOGLE_APPLICATION_CREDENTIALS='/synthetic/key.json'), dict(PAYPAL_CLIENT_SECRET='SENTINEL'),
                   dict(WIF_PROVIDER='projects/1005755179074/locations/global/workloadIdentityPools/p/providers/q')]:
        with pytest.raises(ValueError) as error:
            migrate.prepare({**{k: v for k, v in environment().items() if not k.startswith('GITHUB_')}, **update}, ENDPOINTS)
        assert 'SENTINEL' not in str(error.value)
    # The new functions must be real HTTP endpoints of the code; anything else is refused.
    for endpoints in [[e for e in ENDPOINTS if e['id'] != 'deployment_health'],
                      [dict(e, kind='event') if e['id'] == 'deployment_health' else e for e in ENDPOINTS]]:
        with pytest.raises(ValueError):
            manifest_for(endpoints=endpoints)


def test_existing_inventory_is_the_update_set_the_site_and_at_most_the_legacy_function():
    manifest = manifest_for()
    migrate.validate_existing_inventory(manifest, live(manifest), HOSTING)
    migrate.validate_existing_inventory(manifest, live(manifest, legacy=()), HOSTING)    # legacy function deleted
    base = [e['id'] for e in ENDPOINTS if e['id'] not in NEW]
    for rows, hosting in [(live(manifest, python=base[:-1]), HOSTING),               # a function is missing
                          (live(manifest, python=base + ['extra']), HOSTING),        # unknown function
                          (live(manifest, python=base + ['deployment_health']), HOSTING),  # a new function already exists
                          (live(manifest, site=0), HOSTING), (live(manifest, site=2), HOSTING),
                          (live(manifest, legacy=('app', 'other')), HOSTING),        # unknown legacy function
                          (live(manifest), {}), (live(manifest), {'releases': []})]:
        with pytest.raises(ValueError):
            migrate.validate_existing_inventory(manifest, rows, hosting)


def test_invokers_must_match_before_the_first_write():
    manifest = manifest_for()
    runtime = 'serviceAccount:' + manifest['identities']['RUNTIME_SERVICE_ACCOUNT']
    policies = {'get-event': ['allUsers'], 'nightly': [runtime]}
    seen = []

    def cloud(m, *args):
        seen.append(args[3])
        members = policies[args[3]]
        return json.dumps({'bindings': [{'role': 'roles/run.invoker', 'members': members}]})
    assert migrate.invoker_mismatches(manifest, cloud) == []
    assert sorted(seen) == ['get-event', 'nightly'], 'event functions and the new functions have nothing to check'
    for wrong in [{'get-event': [runtime], 'nightly': [runtime]},                    # http must stay public
                  {'get-event': ['allUsers'], 'nightly': ['serviceAccount:default-compute@x.iam.gserviceaccount.com']},
                  {'get-event': ['allUsers', 'user:x@example.com'], 'nightly': [runtime]}]:
        policies = wrong
        assert migrate.invoker_mismatches(manifest, cloud)
    assert migrate.invoker_mismatches(manifest, lambda *a: '{}') == ['get_event', 'nightly']


def test_after_the_backend_phase_the_site_keeps_its_legacy_identity_until_hosting_runs(monkeypatch):
    manifest = manifest_for()
    everything = [e['id'] for e in ENDPOINTS]
    rows = live(manifest, python=everything)
    legacy_site = [dict(r, serviceConfig={'serviceAccountEmail': 'default@x.iam.gserviceaccount.com'}) if 'ssr' in r['name'] else r
                   for r in rows]
    monkeypatch.setattr(migrate.release, 'verify_function_releases', lambda *a, **k: None)
    migrate.verify_deployed(manifest, lambda *a: json.dumps(legacy_site))               # backend phase
    with pytest.raises(ValueError):
        migrate.verify_deployed(manifest, lambda *a: json.dumps(legacy_site), hosting=True)   # hosting phase
    monkeypatch.setattr(migrate.release, 'smoke', lambda *a, **k: None)
    migrate.verify_deployed(manifest, lambda *a: json.dumps(rows), hosting=True)
    migrate.verify_deployed(manifest, lambda *a: json.dumps(live(manifest, python=everything, legacy=())), hosting=True)
    for bad in [live(manifest, python=everything[:-1]), live(manifest, python=everything + ['extra']),
                [dict(r, buildConfig={}) if r is rows[0] else r for r in rows],
                [dict(r, serviceConfig={}) if r is rows[0] else r for r in rows],
                [dict(r, name=r['name'].replace('us-central1', 'europe-west1')) if r is rows[0] else r for r in rows],
                live(manifest, python=everything, legacy=('app', 'other'))]:
        with pytest.raises(ValueError):
            migrate.verify_deployed(manifest, lambda *a, b=bad: json.dumps(b))


def test_apply_needs_its_own_explicit_approval():
    env = {**environment(), 'BOOTSTRAP_OPERATOR_ADC': '/synthetic/private-adc.json'}
    manifest = manifest_for()
    for approvals in [{}, {'MIGRATION_APPROVED': 'true'}, {'BOOTSTRAP_CLOUD_APPROVED': 'true', 'BOOTSTRAP_DATA_REVIEWED': 'true'},
                      {'PRODUCTION_MIGRATION_APPROVED': 'yes'}]:
        with pytest.raises(ValueError, match='explicit production migration approval'):
            migrate.apply(manifest, {**env, **approvals})


def run_apply(tmp_path, monkeypatch, *, fail_on=None, bad_invoker=False):
    env = {**environment(), 'PRODUCTION_MIGRATION_APPROVED': 'true', 'BOOTSTRAP_OPERATOR_ADC': '/synthetic/private-adc.json'}
    manifest = manifest_for()
    scratch = tmp_path / '.local/release'
    scratch.mkdir(parents=True)
    bootstrap = migrate.bootstrap
    monkeypatch.setattr(migrate, 'ROOT', tmp_path)
    monkeypatch.setattr(bootstrap, 'discover_endpoints', lambda: ENDPOINTS)
    monkeypatch.setattr(bootstrap, 'source_check', lambda *a: None)
    repository = {'name': f"projects/{PROJECT}/locations/us-central1/repositories/gcf-artifacts",
        'labels': {'firebase-functions-cleanup-opted-out': 'true'}}
    runtime = 'serviceAccount:' + manifest['identities']['RUNTIME_SERVICE_ACCOUNT']

    def cloud(m, *args):
        if args[:2] == ('artifacts', 'repositories'):
            return json.dumps(repository)
        if args[:3] == ('run', 'services', 'list'):
            return json.dumps([{'metadata': {'name': 'get-event'}, 'status': {'traffic': [{'revisionName': 'get-event-00001'}]}}])
        if args[:3] == ('run', 'services', 'get-iam-policy'):
            members = ['allUsers'] if args[3] == 'get-event' else [runtime]
            return json.dumps({'bindings': [{'role': 'roles/run.invoker', 'members': ['user:x@example.com'] if bad_invoker else members}]})
        return json.dumps(live(manifest))
    monkeypatch.setattr(bootstrap, 'operator_cloud', lambda *a: cloud)
    monkeypatch.setattr(migrate.release, 'cloud_preflight', lambda *a, **k: None)
    monkeypatch.setattr(migrate.release, 'hosting', lambda *a, **k: HOSTING)
    monkeypatch.setattr(migrate.release, 'write_configuration', lambda *a: None)
    calls, verifications = [], []
    real_command = migrate.release.command

    def command(args, **kwargs):
        if args[:2] == ['git', 'rev-parse']:  # component identity lookup, not a CLI command
            return real_command(args, **kwargs)
        calls.append(args[-1])
        assert Path(args[1]).name == 'firebase-migrate-production.cjs', 'never the bootstrap, staging-migration or release CLI entry'
        assert kwargs['env']['GOOGLE_APPLICATION_CREDENTIALS'] == env['BOOTSTRAP_OPERATOR_ADC']
        assert list(Path(kwargs['env']['XDG_CONFIG_HOME']).iterdir()) == []
        if args[-1] == fail_on:
            raise ValueError('TOKEN-SENTINEL')
        return ''
    monkeypatch.setattr(migrate.release, 'command', command)
    monkeypatch.setattr(migrate, 'verify_deployed', lambda m, c, **kw: verifications.append(kw))
    try:
        migrate.apply(manifest, env)
        error = None
    except ValueError as raised:
        error = raised
    result_file = scratch / 'migration-production-result.json'
    return calls, verifications, error, json.loads(result_file.read_text()) if result_file.exists() else None, scratch


def test_apply_checks_everything_then_updates_backend_then_site_and_verifies_each_phase(tmp_path, monkeypatch):
    calls, verifications, error, result, scratch = run_apply(tmp_path, monkeypatch)
    assert error is None
    assert calls == ['validate', 'backend', 'hosting']
    assert verifications == [{}, {'hosting': True}]
    assert result['status'] == 'migrated-not-a-rollback-baseline'
    assert set(result) == {'schema', 'project', 'sha', 'components', 'status'}
    record = scratch / 'pre-migration-traffic.json'
    assert json.loads(record.read_text())[0]['status']['traffic'][0]['revisionName'] == 'get-event-00001'
    assert oct(record.stat().st_mode & 0o777) == '0o600'
    assert list(scratch.glob('operator-*')) == []


def test_a_wrong_invoker_stops_before_any_write(tmp_path, monkeypatch):
    calls, verifications, error, result, _ = run_apply(tmp_path, monkeypatch, bad_invoker=True)
    assert 'owner provisioning needed' in str(error) and 'get_event' in str(error)
    assert calls == [] and verifications == [] and result is None


def test_failed_phase_stops_without_retry_rollback_or_leaking_diagnostics(tmp_path, monkeypatch):
    calls, verifications, error, result, _ = run_apply(tmp_path, monkeypatch, fail_on='backend')
    assert 'SENTINEL' not in str(error) and 'no automatic rollback or retry' in str(error)
    assert calls == ['validate', 'backend'] and verifications == []
    assert result['status'] == 'incomplete-owner-investigation-required'


def test_retention_rule_matches_the_cli_guard():
    name = f'projects/{PROJECT}/locations/us-central1/repositories/gcf-artifacts'
    keep, delete = {'action': 'KEEP'}, {'action': 'DELETE'}
    optout = {'firebase-functions-cleanup-opted-out': 'true'}
    for repository in [{'name': name, 'labels': optout},
                       {'name': name, 'labels': optout, 'cleanupPolicies': {'a': keep, 'b': delete}, 'cleanupPolicyDryRun': True},
                       {'name': name, 'cleanupPolicies': {'a': keep}},
                       {'name': name, 'cleanupPolicies': {'a': keep, 'b': delete}, 'cleanupPolicyDryRun': True}]:
        migrate.retention_allowed(repository, name)
    for repository in [{'name': name}, {'name': name, 'cleanupPolicies': {}},
                       # the opt-out label alone does not disable an existing DELETE policy (this passed the old check)
                       {'name': name, 'labels': optout, 'cleanupPolicies': {'a': delete}},
                       {'name': name, 'labels': optout, 'cleanupPolicies': {'a': keep, 'b': delete}, 'cleanupPolicyDryRun': False},
                       {'name': name, 'cleanupPolicies': {'a': keep, 'b': delete}},
                       {'name': 'projects/other/locations/us-central1/repositories/gcf-artifacts', 'labels': optout}]:
        with pytest.raises(ValueError):
            migrate.retention_allowed(repository, name)


def test_an_interrupt_marks_the_run_incomplete_and_is_not_swallowed(tmp_path, monkeypatch):
    env = {**environment(), 'PRODUCTION_MIGRATION_APPROVED': 'true', 'BOOTSTRAP_OPERATOR_ADC': '/synthetic/private-adc.json'}
    manifest = manifest_for()
    scratch = tmp_path / '.local/release'
    scratch.mkdir(parents=True)
    bootstrap = migrate.bootstrap
    monkeypatch.setattr(migrate, 'ROOT', tmp_path)
    monkeypatch.setattr(bootstrap, 'discover_endpoints', lambda: ENDPOINTS)
    monkeypatch.setattr(bootstrap, 'source_check', lambda *a: None)
    monkeypatch.setattr(bootstrap, 'operator_cloud', lambda *a: lambda *x: '[]')
    monkeypatch.setattr(migrate, 'read_checks', lambda *a: None)
    monkeypatch.setattr(migrate.release, 'write_configuration', lambda *a: None)
    real_command = migrate.release.command

    def command(args, **kwargs):
        if args[:2] == ['git', 'rev-parse']:
            return real_command(args, **kwargs)
        if args[-1] == 'backend':
            raise KeyboardInterrupt()
        return ''
    monkeypatch.setattr(migrate.release, 'command', command)
    with pytest.raises(KeyboardInterrupt):
        migrate.apply(manifest, env)
    assert json.loads((scratch / 'migration-production-result.json').read_text())['status'] == 'incomplete-owner-investigation-required'


def test_update_only_mode_creates_nothing_and_expects_every_function_to_exist():
    endpoints = ENDPOINTS
    env = {key: value for key, value in environment().items() if not key.startswith('GITHUB_')}
    manifest = migrate.prepare(env, endpoints, create=[])
    assert manifest['bootstrap']['create'] == []
    everything = [e['id'] for e in endpoints]
    migrate.validate_existing_inventory(manifest, live(manifest, python=everything), HOSTING)
    # The first-run inventory (new functions missing) is not valid for update-only, and vice versa.
    with pytest.raises(ValueError):
        migrate.validate_existing_inventory(manifest, live(manifest), HOSTING)
    first = manifest_for()
    with pytest.raises(ValueError):
        migrate.validate_existing_inventory(first, live(first, python=everything), HOSTING)
    # `create` can never name a function outside the approved new ones, and cannot repeat.
    for bad in [['get_event'], ['deployment_health', 'deployment_health'], ['on_member']]:
        with pytest.raises(ValueError):
            migrate.prepare(env, endpoints, create=bad)
    assert migrate.prepare(env, endpoints, create=['deployment_health'])['bootstrap']['create'] == ['deployment_health']


def test_the_migration_refuses_event_functions_whose_trigger_account_cannot_invoke_them(monkeypatch):
    manifest = manifest_for()
    everything = [e['id'] for e in ENDPOINTS]
    rows = live(manifest, python=everything)
    account = manifest['identities']['RUNTIME_SERVICE_ACCOUNT']
    event_row = dict(rows[1], eventTrigger={'serviceAccountEmail': account},
                     serviceConfig={**rows[1].get('serviceConfig', {}), 'service': 'on-member'})
    rows = [rows[0], event_row] + rows[2:]
    monkeypatch.setattr(migrate.release, 'verify_function_releases', lambda *a, **k: None)
    bindings = {'bindings': [{'role': 'roles/run.invoker', 'members': ['serviceAccount:' + account]}]}

    def cloud(m, *args, policy=bindings):
        return json.dumps(policy) if args[:3] == ('run', 'services', 'get-iam-policy') else json.dumps(rows)
    migrate.verify_deployed(manifest, cloud)
    with pytest.raises(ValueError, match='event trigger account may invoke its service'):
        migrate.verify_deployed(manifest, lambda m, *a: cloud(m, *a, policy={}))
