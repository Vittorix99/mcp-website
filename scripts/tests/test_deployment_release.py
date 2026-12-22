"""Release boundaries: public configuration, trusted provenance, immutable rollback."""
import importlib.util
import json
from pathlib import Path

import io
import re
from urllib.error import HTTPError

import pytest

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('deployment_release', ROOT / 'scripts/deployment/release.py')
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)


@pytest.mark.parametrize('exit_code', [2, 17])
def test_child_failure_retains_operation_and_exit_code_without_raw_output(monkeypatch, exit_code):
    import subprocess
    monkeypatch.setattr(release.subprocess, 'run', lambda *a, **kw: subprocess.CompletedProcess(
        a[0], exit_code, stdout='PRIVATE_SENTINEL', stderr='PERMISSION_DENIED PRIVATE_SENTINEL'))
    with pytest.raises(release.CommandFailure) as error:
        release.command(['gcloud','run','services','update-traffic','private-sentinel'])
    report = release.failure_metadata(error.value)
    assert report['operation'] == 'gcloud.run.services.update-traffic'
    assert report['exit_code'] == exit_code
    assert report['category'] == 'permission-denied'
    assert 'PRIVATE_SENTINEL' not in json.dumps(report)
    assert 'private-sentinel' not in json.dumps(report)


def test_failure_metadata_never_exposes_unknown_errors_or_http_payload():
    from urllib.error import HTTPError
    error = HTTPError('https://private-sentinel', 403, 'PRIVATE_SENTINEL', {}, None)
    assert release.failure_metadata(error)['http_status'] == 403
    for error in [error, ValueError('PRIVATE_SENTINEL'), RuntimeError('PRIVATE_SENTINEL')]:
        assert 'sentinel' not in json.dumps(release.failure_metadata(error)).lower()


def test_validation_failure_keeps_its_trusted_field():
    with pytest.raises(ValueError) as error:
        release.require(False,'rollback service inventory')
    assert release.failure_metadata(error.value)['validation'] == 'rollback service inventory'


def test_probe_permission_diagnostic_retains_only_known_key_permission(monkeypatch):
    import subprocess
    stderr = ('RELEASE_PERMISSION_DENIED\nRELEASE_PROBE_PHASE=project-permissions\n'
        'RELEASE_MISSING_PERMISSION=apikeys.keys.getKeyString\nRELEASE_MISSING_PERMISSION=PRIVATE_SENTINEL\n')
    monkeypatch.setattr(release.subprocess, 'run', lambda *a, **kw:
        subprocess.CompletedProcess(a[0], 1, stdout='PRIVATE_SENTINEL', stderr=stderr))
    with pytest.raises(release.CommandFailure) as error:
        release.command(['node',str(ROOT / 'scripts/deployment/firebase.cjs'),'probe'])
    report = release.failure_metadata(error.value)
    assert report['operation'] == 'firebase.probe'
    assert report['probe_phase'] == 'project-permissions'
    assert report['missing_permissions'] == ['apikeys.keys.getKeyString']
    assert 'PRIVATE_SENTINEL' not in json.dumps(report)


def test_failure_retains_only_a_masked_google_api_target(monkeypatch):
    import subprocess
    stderr = ('RELEASE_API_TARGET=cloudfunctions.googleapis.com/v2/projects/*/locations/*/functions/*:setIamPolicy\n'
        'RELEASE_API_TARGET=evil.example.com/PRIVATE_SENTINEL\nRELEASE_SDK_STATUS=403\n')
    monkeypatch.setattr(release.subprocess, 'run', lambda *a, **kw:
        subprocess.CompletedProcess(a[0], 1, stdout='PRIVATE_SENTINEL', stderr=stderr))
    with pytest.raises(release.CommandFailure) as error:
        release.command(['node',str(ROOT / 'scripts/deployment/firebase.cjs'),'hosting'])
    report = release.failure_metadata(error.value)
    assert report['api_target'] == 'cloudfunctions.googleapis.com/v2/projects/*/locations/*/functions/*:setIamPolicy'
    assert report['sdk_status'] == 403
    assert 'PRIVATE_SENTINEL' not in json.dumps(report)


def test_failure_retains_static_guard_and_named_permissions_only(monkeypatch):
    import subprocess
    stderr = ('RELEASE_GUARD=Missing permissions on configured service account; owner provisioning required\n'
        'RELEASE_PERMISSIONS=cloudfunctions.functions.create,run.services.setIamPolicy\n'
        'RELEASE_GUARD=PRIVATE_SENTINEL secret=abc123 {x}\nRELEASE_PERMISSIONS=bad value PRIVATE_SENTINEL\n')
    monkeypatch.setattr(release.subprocess, 'run', lambda *a, **kw:
        subprocess.CompletedProcess(a[0], 1, stdout='PRIVATE_SENTINEL', stderr=stderr))
    with pytest.raises(release.CommandFailure) as error:
        release.command(['node',str(ROOT / 'scripts/deployment/firebase.cjs'),'backend'])
    report = release.failure_metadata(error.value)
    assert report['guard'] == 'Missing permissions on configured service account; owner provisioning required'
    assert report['permissions_named'] == ['cloudfunctions.functions.create', 'run.services.setIamPolicy']
    assert 'PRIVATE_SENTINEL' not in json.dumps(report)


def test_failure_retains_only_a_masked_message_line(monkeypatch):
    import subprocess
    stderr = ('RELEASE_MESSAGE=Failed to read https://secretmanager.googleapis.com/v1/projects/*/secrets/*: denied for *\n'
        'RELEASE_MESSAGE=bad {value} PRIVATE_SENTINEL<script>\n')
    monkeypatch.setattr(release.subprocess, 'run', lambda *a, **kw:
        subprocess.CompletedProcess(a[0], 1, stdout='PRIVATE_SENTINEL', stderr=stderr))
    with pytest.raises(release.CommandFailure) as error:
        release.command(['node',str(ROOT / 'scripts/deployment/firebase.cjs'),'backend'])
    report = release.failure_metadata(error.value)
    assert report['message'] == 'Failed to read https://secretmanager.googleapis.com/v1/projects/*/secrets/*: denied for *'
    assert 'PRIVATE_SENTINEL' not in json.dumps(report)


def test_main_reports_both_failures_without_losing_rollback_reason(monkeypatch, tmp_path, capsys):
    manifest = release.prepare('staging', inputs())
    monkeypatch.setattr(release, 'ROOT', tmp_path)
    scratch = tmp_path / '.local/release'
    scratch.mkdir(parents=True)
    (scratch / 'snapshot.json').write_text(json.dumps(snapshot(manifest)))
    (scratch / 'config.json').write_text(json.dumps(manifest))
    monkeypatch.setattr('sys.argv', ['release.py','deploy','--environment','staging'])
    monkeypatch.setattr(release, 'prepare', lambda *a: manifest)
    monkeypatch.setattr(release, 'preflight', lambda *a, **kw: None)
    monkeypatch.setattr(release, 'release_environment', lambda _: {'GOOGLE_APPLICATION_CREDENTIALS':'synthetic'})
    monkeypatch.setattr(release, 'command', lambda *a, **kw: '')
    monkeypatch.setattr(release, 'cloud_preflight', lambda _: None)
    monkeypatch.setattr(release, 'read_live', lambda _: healths(manifest))
    monkeypatch.setattr(release, 'stale_secret_versions', lambda _: [])
    def deploy(*args):
        raise release.CommandFailure({'operation':'firebase.hosting','exit_code':17,'category':'permission-denied'})
    def rollback(*args):
        release.require(False, 'rollback service inventory')
    monkeypatch.setattr(release, 'execute_release', deploy)
    monkeypatch.setattr(release, 'rollback', rollback)
    with pytest.raises(ValueError) as error:
        release.main()
    reports = [json.loads(line) for line in capsys.readouterr().err.splitlines()]
    assert reports[0]['stage'] == 'deploy' and reports[0]['exit_code'] == 17
    assert reports[1]['stage'] == 'rollback' and reports[1]['validation'] == 'rollback service inventory'
    assert release.failure_metadata(error.value)['category'] == 'rollback-incomplete'


def test_verify_routes_only_to_read_only_probe_and_filters_child_stdout(monkeypatch, capsys):
    manifest = release.prepare('staging', inputs())
    probe = dict(mode='read-only',firebase_auth=True,hosting_read=True,web_config_read=True,
        admin_config_read=True,project_permissions=True,account_actas=True)
    monkeypatch.setattr('sys.argv', ['release.py','verify','--environment','staging'])
    monkeypatch.setattr(release, 'prepare', lambda *a: manifest)
    checks = []
    monkeypatch.setattr(release, 'preflight', lambda *a, **kw: checks.append(kw['read_only']))
    monkeypatch.setattr(release, 'release_environment', lambda _: {'GOOGLE_APPLICATION_CREDENTIALS':'synthetic'})
    monkeypatch.setattr(release, 'cloud_preflight', lambda _: None)
    monkeypatch.setattr(release, 'cloud_functions', lambda _: [])
    monkeypatch.setattr(release, 'verify_trigger_invokers', lambda _: 0)
    calls = []
    def command(args, **kw):
        assert args[:2] == ['node',str(ROOT / 'scripts/deployment/firebase.cjs')]
        calls.append(args[2])
        assert args[2] in {'validate','probe','backend-check'}
        return 'PRIVATE_SENTINEL\n' + json.dumps(probe) if args[2] == 'probe' else ''
    monkeypatch.setattr(release, 'command', command)
    for name in ['snapshot_release','execute_release','rollback','write_configuration']:
        monkeypatch.setattr(release, name, lambda *a, **kw: pytest.fail('Read-only probe attempted mutation'))
    release.main()
    # The dry run validates the backend deploy (read-only); it never deploys, builds or uploads.
    assert calls == ['validate','probe','backend-check'] and checks == [True]
    assert 'PRIVATE_SENTINEL' not in capsys.readouterr().out


def inputs(environment='staging'):
    project = 'mcp-website-dev-39539' if environment == 'staging' else 'mcp-website-2a1ad'
    return dict(GITHUB_REPOSITORY='Vittorix99/mcp-website', GITHUB_REPOSITORY_ID='899139661',
        GITHUB_REF='refs/heads/main', GITHUB_EVENT_NAME='push', GITHUB_SHA='a' * 40,
        GITHUB_WORKFLOW_REF='Vittorix99/mcp-website/.github/workflows/release.yml@refs/heads/main',
        WIF_PROVIDER='projects/123456789/locations/global/workloadIdentityPools/github/providers/release',
        DEPLOY_SERVICE_ACCOUNT=f'github-deploy@{project}.iam.gserviceaccount.com',
        BUILD_SERVICE_ACCOUNT=f'functions-build@{project}.iam.gserviceaccount.com',
        RUNTIME_SERVICE_ACCOUNT=f'app-runtime@{project}.iam.gserviceaccount.com',
        WEB_RUNTIME_SERVICE_ACCOUNT=f'web-runtime@{project}.iam.gserviceaccount.com',
        FIREBASE_API_KEY='public-web-api-key', FIREBASE_APP_ID='1:123456789:web:abc',
        PAYPAL_CLIENT_ID='public-client-id', MAILERSEND_FROM_EMAIL='hello@example.com',
        MAILERSEND_FROM_NAME='MCP', MAIL_ALLOWED_RECIPIENTS='test@example.com,admin@example.com',
        SOUNDCLOUD_CLIENT_ID='public-soundcloud-id')


@pytest.mark.parametrize('environment', ['staging', 'production'])
def test_public_configuration_is_explicit_and_stamped(environment):
    manifest = release.prepare(environment, inputs(environment))
    assert manifest['sha'] == 'a' * 40
    backend, site = manifest['components']['backend'], manifest['components']['site']
    assert manifest['backend']['MCP_CONFIG_DIGEST'] == backend['digest']
    assert manifest['backend']['MCP_BACKEND_TREE'] == backend['tree']
    assert 'MCP_RELEASE_SHA' not in manifest['backend'], 'the commit must not be stamped into backend functions'
    assert manifest['frontend']['NEXT_PUBLIC_CONFIGURATION_DIGEST'] == site['digest']
    assert manifest['frontend']['NEXT_PUBLIC_SITE_TREE'] == site['tree']
    assert manifest['frontend']['NEXT_PUBLIC_RELEASE_SHA'] == manifest['sha']
    assert manifest['backend']['MCP_RUNTIME_SERVICE_ACCOUNT'].startswith('app-runtime@')
    assert all('SECRET' not in key and not key.endswith('API_KEY') for key in manifest['backend'])
    assert manifest['backend']['MAIL_MODE'] == ('staging' if environment == 'staging' else 'live')
    assert release.prepare(environment, dict(reversed(list(inputs(environment).items())))) == manifest


def fast_inputs():
    env = inputs('production')
    baseline = release.prepare('production', env)['components']
    return dict(env, RELEASE_ROUTE_MODE='fast',
        FAST_RELEASE_BACKEND_TREE=baseline['backend']['tree'],
        FAST_RELEASE_BACKEND_DIGEST=baseline['backend']['digest'],
        FAST_RELEASE_SITE_DIGEST=baseline['site']['digest'])


def test_fast_preparation_accepts_the_verified_production_configuration():
    assert release.prepare('production', fast_inputs())['environment'] == 'production'


@pytest.mark.parametrize('key,value', [
    ('MAILERSEND_FROM_NAME', 'Changed sender'),
    ('FIREBASE_APP_ID', 'Changed public app'),
    ('FAST_RELEASE_BACKEND_TREE', 'b' * 40),
    ('FAST_RELEASE_BACKEND_DIGEST', 'b' * 64),
    ('FAST_RELEASE_SITE_DIGEST', ''),
    ('RELEASE_ROUTE_MODE', 'unknown'),
    ('RELEASE_ROUTE_MODE', 'none'),
])
def test_fast_preparation_refuses_configuration_drift_or_invalid_proof(key, value):
    env = fast_inputs()
    env[key] = value
    with pytest.raises(release.ValidationFailure):
        release.prepare('production', env)


def test_fast_preparation_refuses_a_backend_source_change(synthetic_component_trees):
    env = fast_inputs()
    synthetic_component_trees['mcp-backend/functions'] = 'changed backend'
    with pytest.raises(release.ValidationFailure):
        release.prepare('production', env)


def test_fast_preparation_is_not_a_staging_mode():
    env = dict(inputs(), **{key: value for key, value in fast_inputs().items()
        if key.startswith('FAST_RELEASE_') or key == 'RELEASE_ROUTE_MODE'})
    with pytest.raises(release.ValidationFailure):
        release.prepare('staging', env)


def test_fast_check_refuses_a_secret_rotation_before_recording_or_validating_backend_scope(monkeypatch, tmp_path):
    import sys
    env = fast_inputs()
    manifest = release.prepare('production', env)
    for key, value in env.items():
        monkeypatch.setenv(key, value)
    monkeypatch.setattr(sys, 'argv', ['release.py', 'check', '--environment', 'production'])
    monkeypatch.setattr(release, 'ROOT', tmp_path)
    monkeypatch.setattr(release, 'prepare', lambda *a: manifest)
    monkeypatch.setattr(release, 'preflight', lambda *a, **kw: None)
    monkeypatch.setattr(release, 'release_environment', lambda _: {'GOOGLE_APPLICATION_CREDENTIALS': 'synthetic'})
    monkeypatch.setattr(release, 'cloud_preflight', lambda _: None)
    monkeypatch.setattr(release, 'read_live', lambda _: {})
    monkeypatch.setattr(release, 'plan_release', lambda *a: {'backend': False, 'site': True})
    monkeypatch.setattr(release, 'stale_secret_versions', lambda _: ['SYNTHETIC_SECRET'])
    calls = []
    def command(args, **kwargs):
        calls.append(args[-1])
        assert args[-1] == 'validate', 'Fast release attempted a backend operation'
        return ''
    monkeypatch.setattr(release, 'command', command)
    with pytest.raises(release.ValidationFailure):
        release.main()
    assert calls == ['validate']
    assert not (tmp_path / '.local/release/scope.json').exists()


STAGING_TRIGGERS = {'on_participant_created', 'on_membership_created', 'process_send_location_job',
    'process_analytics_rebuild_job', 'on_purchase_written', 'on_participant_written', 'on_entrance_scan_written',
    'on_membership_written'}
SCHEDULED_JOBS = {'rebuild_analytics_nightly', 'cleanup_stale_data', 'invalidate_memberships_new_year'}


def test_real_sdk_inventory_matches_staging_http_and_trigger_release_profile():
    manifest = release.prepare('staging', inputs())
    names = release.expected_functions(manifest, {})
    assert len(names) == 138
    assert 'deployment_health' in names
    assert STAGING_TRIGGERS <= set(names)
    assert not SCHEDULED_JOBS & set(names)


def test_expected_inventory_is_http_and_event_on_staging_and_unchanged_complete_discovery_on_production(monkeypatch):
    calls = []
    rows = [dict(id='get_event', kind='http'), dict(id='on_member', kind='event'), dict(id='nightly', kind='schedule')]
    staging, production = release.prepare('staging', inputs()), release.prepare('production', inputs('production'))

    def command(args, **kwargs):
        calls.append((args, kwargs))
        return json.dumps(rows) if 'discover_endpoints' in args[-1] else json.dumps(['get_event', 'nightly', 'on_member'])
    monkeypatch.setattr(release, 'command', command)
    assert release.expected_functions(staging, {}) == ['get_event', 'on_member']
    # Production keeps the full SDK registry (scheduled jobs included) through the same command as before.
    assert release.expected_functions(production, {'PATH': '/synthetic'}) == ['get_event', 'nightly', 'on_member']
    args, kwargs = calls[-1]
    assert args[1:] == ['-c', 'import json; from firebase_functions.private.serving import get_functions; '
        'print(json.dumps(sorted(get_functions())))']
    assert kwargs['cwd'] == ROOT / 'mcp-backend/functions'
    assert kwargs['env'] == {'PATH': '/synthetic', **production['backend'], 'ADMIN_PORT': '8087'}


@pytest.mark.parametrize('live,accepted', [
    (['deployment_health', 'on_member'], True),        # HTTP and triggers: the staging profile
    (['deployment_health'], False),                    # triggers missing (this pipeline before the activation)
    (['deployment_health', 'on_member', 'nightly'], False)])  # a scheduled job is never expected on staging
def test_staging_snapshot_expects_http_and_triggers_but_no_scheduled_job(monkeypatch, live, accepted):
    manifest = release.prepare('staging', inputs())
    monkeypatch.setattr(release, 'read_live', lambda _: healths(manifest))
    monkeypatch.setattr(release, 'verify_topology', lambda *_, **__: None)
    monkeypatch.setattr(release, 'cloud_functions', lambda _: [
        dict(name=name, labels={'firebase-functions-codebase':'python_codebase'}) for name in live])
    monkeypatch.setattr(release, 'command', lambda *a, **k: json.dumps([dict(id='deployment_health', kind='http'),
        dict(id='on_member', kind='event'), dict(id='nightly', kind='schedule')]))
    checked = []
    monkeypatch.setattr(release, 'verify_function_releases', lambda _: checked.append('revisions'))
    monkeypatch.setattr(release, 'smoke', lambda *a, **kw: None)
    if accepted:
        # Past the inventory gate the snapshot goes on to the SSR target check (no SSR in this synthetic inventory).
        with pytest.raises(ValueError, match='SSR rollback target'):
            release.snapshot_release(manifest, {})
    else:
        with pytest.raises(ValueError, match='function inventory changed'):
            release.snapshot_release(manifest, {})
    assert checked == []


@pytest.mark.parametrize(('key', 'value'), [
    ('GITHUB_EVENT_NAME', 'pull_request'), ('GITHUB_EVENT_NAME', 'workflow_run'),
    ('GITHUB_REF', 'refs/heads/other'), ('GITHUB_REPOSITORY', 'attacker/mcp-website'),
    ('GITHUB_REPOSITORY_ID', '1'), ('GITHUB_SHA', 'latest'),
    ('GITHUB_WORKFLOW_REF', 'Vittorix99/mcp-website/.github/workflows/pr.yml@refs/heads/main'),
    ('DEPLOY_SERVICE_ACCOUNT', 'deploy@wrong.iam.gserviceaccount.com'),
    ('RUNTIME_SERVICE_ACCOUNT', 'app-runtime@wrong.iam.gserviceaccount.com'),
    ('WIF_PROVIDER', 'arbitrary'), ('FIREBASE_APP_ID', ''),
    ('PAYPAL_CLIENT_SECRET', 'DO-NOT-PRINT'), ('FIREBASE_TOKEN', 'DO-NOT-PRINT'),
    ('NEXT_PUBLIC_CUSTOM_SECRET', 'DO-NOT-PRINT'),
    ('PAYPAL_CLIENT_ID', 'MCP\nSECRET=DO-NOT-PRINT'),
])
def test_rejects_unsafe_release_inputs_without_echoing_values(key, value):
    with pytest.raises(ValueError) as error:
        release.prepare('staging', {**inputs(), key: value})
    if value:
        assert value not in str(error.value)


def test_production_cannot_reuse_staging_identities():
    with pytest.raises(ValueError):
        release.prepare('production', inputs())


def test_build_identity_is_explicit_separate_and_bound_into_the_digest():
    manifest = release.prepare('staging', inputs())
    assert manifest['identities']['BUILD_SERVICE_ACCOUNT'] == inputs()['BUILD_SERVICE_ACCOUNT']
    changed = release.prepare('staging', {**inputs(),
        'BUILD_SERVICE_ACCOUNT':'another-build@mcp-website-dev-39539.iam.gserviceaccount.com'})
    assert changed['components']['backend']['digest'] != manifest['components']['backend']['digest']
    assert changed['components']['site']['digest'] != manifest['components']['site']['digest']
    for value in ['', inputs()['RUNTIME_SERVICE_ACCOUNT'],
                  'build@mcp-website-2a1ad.iam.gserviceaccount.com',
                  '1005755179074-compute@developer.gserviceaccount.com']:
        with pytest.raises(ValueError):
            release.prepare('staging', {**inputs(), 'BUILD_SERVICE_ACCOUNT':value})


def test_public_configuration_can_be_shared_without_forging_github_identity():
    public = {key:value for key,value in inputs().items() if not key.startswith('GITHUB_')}
    manifest = release.public_configuration('staging', public, 'a' * 40)
    assert manifest == release.prepare('staging', inputs())
    with pytest.raises(ValueError, match='repository identity'):
        release.prepare('staging', public)
    with pytest.raises(ValueError):
        release.public_configuration('staging', public, 'main')


def test_reusable_job_receives_the_environment_build_identity():
    import yaml
    workflow = yaml.safe_load((ROOT / '.github/workflows/deploy-environment.yml').read_text())
    assert workflow['jobs']['release']['env']['BUILD_SERVICE_ACCOUNT'] == '${{ vars.BUILD_SERVICE_ACCOUNT }}'


def test_rollback_artifact_requires_this_repository_main_release_workflow():
    run = dict(repository={'full_name':'Vittorix99/mcp-website', 'id':899139661},
        path='.github/workflows/release.yml', head_branch='main', head_sha='b' * 40,
        event='push', status='completed', conclusion='failure', run_attempt=1)
    release.validate_snapshot_run(run)
    for update in [dict(path='.github/workflows/pr.yml'), dict(head_branch='feature'),
                   dict(event='pull_request'), dict(status='in_progress'), dict(run_attempt=2)]:
        with pytest.raises(ValueError):
            release.validate_snapshot_run({**run, **update})


def healths(manifest):
    backend, site = manifest['components']['backend'], manifest['components']['site']
    return dict(
        backend=dict(status='ok', environment=manifest['environment'], project_id=manifest['project'],
            backend_tree=backend['tree'], configuration_digest=backend['digest']),
        site=dict(status='ok', environment=manifest['environment'], project_id=manifest['project'],
            release_sha=manifest['sha'], site_tree=site['tree'], configuration_digest=site['digest']))


def test_smoke_rejects_wrong_release_even_with_http_success():
    manifest = release.prepare('staging', inputs())
    live = healths(manifest)
    for component, health in live.items():
        release.validate_health(health, manifest, component)
        for key in health:
            with pytest.raises(ValueError):
                release.validate_health({**health, key:'wrong'}, manifest, component)
    # The site commit is provenance: any valid commit passes unless the caller pins it.
    older = {**live['site'], 'release_sha':'c' * 40}
    release.validate_health(older, manifest, 'site')
    with pytest.raises(ValueError):
        release.validate_health(older, manifest, 'site', sha=manifest['sha'])
    with pytest.raises(ValueError):
        release.validate_health({**live['backend'], 'release_sha':manifest['sha']}, manifest, 'backend')


def test_smoke_failure_names_component_and_check_without_values(monkeypatch):
    manifest = release.prepare('staging', inputs())
    live = healths(manifest)
    stale = {**live['site'], 'release_sha':'c' * 40}
    monkeypatch.setattr(release.time, 'sleep', lambda *_: None)
    monkeypatch.setattr(release, 'fetch_json', lambda url: stale if 'web.app' in url else live['backend'])
    with pytest.raises(release.ValidationFailure) as error:
        release.smoke(manifest, site_sha=manifest['sha'])
    assert release.failure_metadata(error.value)['validation'] == 'site health: site release commit (observed cccccccccccc)'
    assert 'c' * 40 not in json.dumps(release.failure_metadata(error.value))
    # A non-validation error (e.g. unreachable endpoint) stays generic.
    def unreachable(url):
        raise OSError('PRIVATE_SENTINEL')
    monkeypatch.setattr(release, 'fetch_json', unreachable)
    with pytest.raises(ValueError, match='Release health check failed'):
        release.smoke(manifest)


def test_smoke_waits_for_a_slow_hosting_release_to_propagate(monkeypatch):
    manifest = release.prepare('staging', inputs())
    sleeps, checks = [], []
    monkeypatch.setattr(release.time, 'sleep', lambda seconds: sleeps.append(seconds))
    monkeypatch.setattr(release, 'fetch_json', lambda url: {})

    def validate(health, manifest, component, **kwargs):
        checks.append(component)
        if component == 'site' and checks.count('site') < 20:
            raise release.ValidationFailure('site release commit')
    monkeypatch.setattr(release, 'validate_health', validate)
    release.smoke(manifest, site_sha=manifest['sha'])
    assert checks.count('site') == 20 and len(sleeps) >= 19


def _smoke_with(monkeypatch, failing, code):
    manifest = release.prepare('staging', inputs())
    seen = []

    def fetch(url):
        seen.append(url.rsplit('/', 1)[-1])
        if url.endswith('/' + failing):
            raise HTTPError(url, code, 'x', {}, io.BytesIO())
        return {}
    monkeypatch.setattr(release, 'fetch_json', fetch)
    monkeypatch.setattr(release, 'validate_health', lambda *_, **__: None)
    release.smoke(manifest)
    return seen


def test_smoke_accepts_an_empty_radio_but_still_checks_every_endpoint(monkeypatch):
    seen = _smoke_with(monkeypatch, 'get_latest_radio_episode', 404)
    assert seen[-1] == 'get_radio_seasons' and 'get_latest_radio_episode' in seen


@pytest.mark.parametrize('endpoint,code', [('get_latest_radio_episode', 500), ('get_latest_radio_episode', 403),
                                           ('get_all_events', 404), ('get_radio_seasons', 404)])
def test_smoke_rejects_other_failures(monkeypatch, endpoint, code):
    with pytest.raises(HTTPError):
        _smoke_with(monkeypatch, endpoint, code)


def test_production_environment_requires_real_reviewer_and_main_only_policy():
    protected = dict(can_admins_bypass=False, protection_rules=[dict(type='required_reviewers',prevent_self_review=False,
        reviewers=[dict(type='User',reviewer={'id':123})])],
        deployment_branch_policy=dict(protected_branches=False,custom_branch_policies=True))
    release.validate_environment('production', protected, [{'name':'main','type':'branch'}])
    for invalid in [{}, {**protected, 'protection_rules':[]},
                    {**protected, 'can_admins_bypass':True}]:
        with pytest.raises(ValueError):
            release.validate_environment('production', invalid, [{'name':'main','type':'branch'}])
    with pytest.raises(ValueError):
        release.validate_environment('production', protected, [{'name':'*','type':'branch'}])


def snapshot(manifest):
    return dict(schema=2, environment=manifest['environment'], project=manifest['project'],
        sha=manifest['sha'], components=manifest['components'],
        hosting_version=f"sites/{manifest['project']}/versions/previous-version",
        services={'public-api':{'traffic':{'public-api-00001-abc':100}}},
        functions=['deployment_health'], secrets=[])


def test_rollback_rejects_cross_environment_or_unresolved_latest_revision():
    manifest = release.prepare('staging', inputs())
    previous = snapshot(manifest)
    release.validate_snapshot(previous, manifest)
    for update in [dict(project='mcp-website-2a1ad'), dict(environment='production'),
        dict(hosting_version='sites/other/versions/v1'), dict(services={}),
        dict(services={'public-api':{'traffic':{'LATEST':100}}}),
        dict(services={'public-api':{'traffic':{'public-api-00001-abc':50}}})]:
        with pytest.raises(ValueError):
            release.validate_snapshot({**previous, **update}, manifest)


@pytest.mark.parametrize('version', ['latest', '', '0', 'disabled'])
def test_rollback_refuses_secret_aliases_before_restoring_traffic(monkeypatch, version):
    manifest = release.prepare('staging', inputs())
    revision = 'public-api-00001-abc'
    monkeypatch.setattr(release, 'gcloud', lambda *args: json.dumps(dict(metadata={'name':revision},
        spec={'containers':[{'env':[{'valueFrom':{'secretKeyRef':{'name':'mail-key', 'key':version}}}]}]})))
    with pytest.raises(ValueError, match='numeric secret versions'):
        release.verify_revision_secrets(manifest, revision)


def test_rollback_validates_every_revision_before_first_mutation(monkeypatch):
    monkeypatch.setattr(release, 'verify_topology', lambda *_, **__: None)
    manifest = release.prepare('staging', inputs())
    previous = snapshot(manifest)
    previous['services']['ssr-site'] = {'traffic':{'ssr-site-00001-abc':100}}
    records = [dict(name='projects/p/locations/us-central1/functions/deployment_health',
        labels={'firebase-functions-codebase':'python_codebase'},
        serviceConfig={'service':'projects/p/locations/us-central1/services/public-api'}),
        dict(name='projects/p/locations/us-central1/functions/ssrsite',
        labels={'firebase-functions-codebase':'firebase-frameworks-' + manifest['project']},
        serviceConfig={'service':'projects/p/locations/us-central1/services/ssr-site'})]
    monkeypatch.setattr(release, 'cloud_functions', lambda _: records)
    checked = []
    def validate_revision(_, revision):
        checked.append(revision)
        if revision.startswith('ssr'):
            raise ValueError('Unavailable revision')
        return set()
    monkeypatch.setattr(release, 'verify_revision_secrets', validate_revision)
    monkeypatch.setattr(release, 'gcloud', lambda *args: pytest.fail('Mutation before validating all targets'))
    monkeypatch.setattr(release, 'hosting', lambda *args, **kwargs: pytest.fail('Premature Hosting release'))
    with pytest.raises(ValueError, match='Unavailable revision'):
        release.rollback(previous, manifest)
    assert len(checked) == 2


@pytest.mark.parametrize('hosting_case', ['changed', 'already-active', 'post-fails', 'readback-drift', 'disabled'])
def test_rollback_restores_backend_ssr_hosting_then_checks_identity(monkeypatch, hosting_case):
    monkeypatch.setattr(release, 'verify_topology', lambda *_, **__: None)
    manifest = release.prepare('staging', inputs())
    previous = snapshot(manifest)
    previous['services']['ssr-site'] = {'traffic':{'ssr-site-00001-abc':100}}
    records = [dict(name='deployment_health', labels={'firebase-functions-codebase':'python_codebase'},
        serviceConfig={'service':'public-api'}),
        dict(name='ssrsite', labels={'firebase-functions-codebase':'firebase-frameworks-' + manifest['project']},
        serviceConfig={'service':'ssr-site'})]
    monkeypatch.setattr(release, 'cloud_functions', lambda _: records)
    monkeypatch.setattr(release, 'verify_revision_secrets', lambda *args: set())
    calls = []
    monkeypatch.setattr(release, 'gcloud', lambda _, *args: calls.append(args))
    active = previous['hosting_version'] if hosting_case in {'already-active','disabled'} else f"sites/{manifest['project']}/versions/newer"
    disabled = hosting_case == 'disabled'
    def hosting(_, path, *, version=None):
        nonlocal active, disabled
        if version is None:
            return {'releases':[{'type':'SITE_DISABLE' if disabled else 'DEPLOY','version':{'name':active}}]}
        if hosting_case == 'already-active':
            pytest.fail('Duplicate active-version publication')
        calls.append(('hosting', version))
        if hosting_case == 'post-fails':
            raise HTTPError('https://public-hosting-api', 400, 'synthetic', {}, None)
        if hosting_case != 'readback-drift':
            active = version
            disabled = False
        return {}
    monkeypatch.setattr(release, 'hosting', hosting)
    monkeypatch.setattr(release, 'service_state', lambda _, service: previous['services'][service])
    monkeypatch.setattr(release, 'smoke', lambda old, **kwargs: calls.append(('health', old['sha'])))
    if hosting_case == 'post-fails':
        with pytest.raises(HTTPError):
            release.rollback(previous, manifest)
        return
    if hosting_case == 'readback-drift':
        with pytest.raises(ValueError, match='restored Hosting version'):
            release.rollback(previous, manifest)
        assert not any(call[0] == 'health' for call in calls)
        return
    release.rollback(previous, manifest)
    assert calls[0][:3] == ('run', 'services', 'update-traffic')
    assert calls[1][:3] == ('run', 'services', 'update-traffic')
    if hosting_case == 'already-active':
        assert calls[2] == ('health', previous['sha'])
    else:
        assert calls[2] == ('hosting', previous['hosting_version'])
        assert calls[3] == ('health', previous['sha'])


def test_read_only_preflight_checks_metadata_and_per_secret_runtime_access(monkeypatch):
    manifest = release.prepare('staging', inputs())
    calls = []
    def cloud(_, *args):
        calls.append(args)
        if args[:2] == ('projects','describe'):
            return manifest['project']
        if args[:3] == ('storage','buckets','describe'):
            return manifest['backend']['STORAGE_BUCKET']
        if args[:2] == ('services','list'):
            return '\n'.join(name + '.googleapis.com' for name in ['cloudfunctions', 'cloudbuild', 'run',
                'artifactregistry', 'secretmanager', 'firebasehosting', 'eventarc', 'pubsub',
                'firestore', 'storage', 'identitytoolkit', 'cloudscheduler'])
        if args[:3] == ('iam','service-accounts','describe'):
            return args[3]
        if args[:3] == ('secrets','versions','describe'):
            return 'ENABLED'
        if args[:2] == ('secrets','get-iam-policy'):
            return json.dumps({'bindings':[{'role':'roles/secretmanager.secretAccessor',
                'members':['serviceAccount:' + manifest['identities']['RUNTIME_SERVICE_ACCOUNT']]}]})
        pytest.fail('Unexpected cloud operation')
    monkeypatch.setattr(release, 'gcloud', cloud)
    release.cloud_preflight(manifest)
    assert all('access' not in call and 'set-iam-policy' not in call and 'enable' not in call for call in calls)


def test_pipeline_does_not_grant_cloud_identity_to_verification_or_prs():
    import yaml
    # PyYAML YAML 1.1 parses the GitHub key "on" as True; account for this in assertions.
    pipeline = yaml.safe_load((ROOT / '.github/workflows/release.yml').read_text())
    jobs = pipeline['jobs']
    assert jobs['verify']['permissions'] == {'contents':'read'}
    assert jobs['production']['needs'] == ['gate', 'route', 'staging', 'production-gate']
    assert "needs.staging.result == 'success'" in jobs['production']['if']
    assert pipeline['concurrency']['cancel-in-progress'] is False
    pr = yaml.safe_load((ROOT / '.github/workflows/pr.yml').read_text())
    assert 'workflow_call' in pr.get('on', pr.get(True))
    assert 'id-token' not in pr['permissions']
    assert not any('secrets' in job for job in jobs.values())


def test_preparation_writes_only_explicit_public_configuration(tmp_path, monkeypatch):
    manifest = release.prepare('staging', inputs())
    (tmp_path / 'mcp-backend/functions').mkdir(parents=True)
    (tmp_path / 'mcp-website').mkdir()
    for directory in [tmp_path / 'mcp-backend/functions', tmp_path / 'mcp-website']:
        (directory / '.env.example').write_text('# Tracked inert template, never loaded\n')
    (tmp_path / 'firebase.json').write_text((ROOT / 'firebase.json').read_text())
    monkeypatch.setattr(release, 'ROOT', tmp_path)
    release.write_configuration(manifest)
    config = json.loads((tmp_path / 'firebase.release.generated.json').read_text())
    assert config['hosting']['frameworksBackend']['serviceAccount'] == manifest['identities']['WEB_RUNTIME_SERVICE_ACCOUNT']
    assert config['hosting']['frameworksBackend'].get('memory') == '512MiB'
    assert (tmp_path / 'firebase.json').read_text() == (ROOT / 'firebase.json').read_text()
    data = (tmp_path / 'mcp-backend/functions' / ('.env.' + manifest['project'])).read_text()
    assert 'MCP_BACKEND_TREE=' in data and 'MCP_RELEASE_SHA' not in data
    assert 'PAYPAL_CLIENT_SECRET=' not in data
    assert 'GOOGLE_APPLICATION_CREDENTIALS=' not in data
    web = (tmp_path / 'mcp-website' / ('.env.' + manifest['project'])).read_text()
    assert 'NEXT_PUBLIC_ENV="staging"' in web and 'NEXT_PUBLIC_RELEASE_SHA="' + manifest['sha'] + '"' in web
    assert all(line.startswith('NEXT_PUBLIC_') for line in web.splitlines())
    assert 'PAYPAL_CLIENT_SECRET' not in web and 'GOOGLE_APPLICATION_CREDENTIALS' not in web
    assert json.loads((tmp_path / '.local/release/config.json').read_text()) == manifest
    # Exercise the installed SDK/CLI and identity guard that consume the generated SSR options.
    import subprocess
    converted = subprocess.run(['node', '-e', """
        const {createRequire} = require('node:module');
        const cli = createRequire(require.resolve('firebase-tools/package.json'));
        const config = require(process.argv[1]).hosting.frameworksBackend;
        const manifest = require(process.argv[2]);
        const {onRequest} = require('firebase-functions/v2/https');
        const {withBuildIdentity} = require(process.argv[3]);
        const discovered = cli('./lib/deploy/functions/runtimes/discovery/v1alpha1.js')
            .buildFromV1Alpha1({endpoints: {ssrsite: onRequest(config, () => {}).__endpoint}},
                manifest.project, 'us-central1', 'nodejs22').endpoints.ssrsite;
        const endpoint = {...discovered,
            id: 'ssrsite', entryPoint: 'ssrsite', runtime: 'nodejs22',
            project: manifest.project, region: 'us-central1',
            codebase: 'firebase-frameworks-' + manifest.project};
        const result = withBuildIdentity(endpoint, manifest,
            cli('./lib/gcp/cloudfunctionsv2.js').functionFromEndpoint);
        console.log(JSON.stringify(result.serviceConfig));
    """, str(tmp_path / 'firebase.release.generated.json'), str(tmp_path / '.local/release/config.json'),
        str(ROOT / 'scripts/deployment/cli-guards.cjs')], cwd=ROOT / 'mcp-website',
        capture_output=True, text=True, check=True)
    service = json.loads(converted.stdout)
    assert service['availableMemory'] == '512Mi'
    assert service['serviceAccountEmail'] == manifest['identities']['WEB_RUNTIME_SERVICE_ACCOUNT']



@pytest.mark.parametrize('environment', ['staging', 'production'])
def test_ssr_memory_policy_changes_site_identity_and_blocks_old_fast_baseline(monkeypatch, environment):
    current = release.prepare(environment, inputs(environment))
    monkeypatch.setattr(release, 'SSR_MEMORY', '256MiB', raising=False)
    previous = release.prepare(environment, inputs(environment))
    assert current['components']['backend'] == previous['components']['backend']
    assert current['components']['site']['tree'] == previous['components']['site']['tree']
    assert current['components']['site']['digest'] != previous['components']['site']['digest']
    assert release.plan_release(current, healths(previous)) == {'backend': False, 'site': True}
    if environment == 'production':
        baseline = previous['components']
        with pytest.raises(release.ValidationFailure, match='verified production baseline'):
            release.validate_release_route(current, {
                'RELEASE_ROUTE_MODE': 'fast',
                'FAST_RELEASE_BACKEND_TREE': baseline['backend']['tree'],
                'FAST_RELEASE_BACKEND_DIGEST': baseline['backend']['digest'],
                'FAST_RELEASE_SITE_DIGEST': baseline['site']['digest'],
            })


def ssr_hosting_channel(manifest, **run):
    return {'release': {'type': 'DEPLOY', 'version': {
        'name': 'sites/' + manifest['project'] + '/versions/current',
        'config': {'rewrites': [{'glob': '**', 'run': {
            'serviceId': 'ssr-site', 'region': 'us-central1', **run}}]}}}}


@pytest.mark.parametrize('memory,split,accepted', [
    ('512Mi', False, True), ('256Mi', False, False), (None, False, False),
    ('1Gi', False, False), ('256Mi', True, False)])
def test_release_checks_every_active_ssr_memory_even_when_site_is_skipped(monkeypatch, memory, split, accepted):
    manifest = release.prepare('staging', inputs())
    monkeypatch.setattr(release, 'verify_function_releases', lambda _: None)
    monkeypatch.setattr(release, 'verify_trigger_invokers', lambda _: None)
    monkeypatch.setattr(release, 'smoke', lambda _, **kw: None)
    monkeypatch.setattr(release, 'hosting', lambda *a, **kw: ssr_hosting_channel(manifest))
    revision = 'ssr-site-00001-abc'
    calls = []

    def cloud(_, *args):
        calls.append(args)
        if args[:2] == ('functions', 'list'):
            return json.dumps([dict(name='ssrsite',
                labels={'firebase-functions-codebase': 'firebase-frameworks-' + manifest['project']},
                serviceConfig={'service': 'ssr-site'})])
        if args[:3] == ('run', 'services', 'describe'):
            traffic = [{'revisionName': revision, 'percent': 100}]
            if split:
                traffic = [{'revisionName': 'ssr-site-00002-abc', 'percent': 50},
                    {'revisionName': revision, 'percent': 50}]
            return json.dumps({'status': {'traffic': traffic}})
        if args[:3] == ('run', 'revisions', 'describe'):
            return json.dumps(dict(metadata={'name': args[3]}, spec={'containers': [
                {'resources': {'limits': {'memory': '512Mi' if args[3] != revision else memory}}}]}))
        pytest.fail('Unexpected cloud operation')

    monkeypatch.setattr(release, 'gcloud', cloud)
    if accepted:
        assert release.execute_release(manifest, {}, {'backend': False, 'site': False}) == []
    else:
        with pytest.raises(release.ValidationFailure, match='SSR memory'):
            release.execute_release(manifest, {}, {'backend': False, 'site': False})
    assert all(call[:2] in [('functions', 'list'), ('run', 'services'), ('run', 'revisions')] for call in calls)


@pytest.mark.parametrize('inventory,traffic,revision', [
    (False, True, True), (True, False, True), (True, True, False)])
def test_ssr_memory_check_requires_readable_active_inventory(monkeypatch, inventory, traffic, revision):
    manifest = release.prepare('staging', inputs())
    records = [dict(labels={'firebase-functions-codebase': 'firebase-frameworks-' + manifest['project']},
        serviceConfig={'service': 'ssr-site'})] if inventory else []
    monkeypatch.setattr(release, 'cloud_functions', lambda *a, **kw: records)
    monkeypatch.setattr(release, 'hosting', lambda *a, **kw: ssr_hosting_channel(manifest))
    monkeypatch.setattr(release, 'gcloud', lambda _, *args: json.dumps(
        {'status': {'traffic': [{'revisionName': 'ssr-site-00001-abc', 'percent': 100}] if traffic else []}}
        if args[:3] == ('run', 'services', 'describe') else
        {'metadata': {'name': 'wrong-revision' if not revision else 'ssr-site-00001-abc'}}))
    with pytest.raises(release.ValidationFailure, match='SSR'):
        release.verify_site_memory(manifest)


@pytest.mark.parametrize('tag_memory,accepted', [('256Mi', False), ('512Mi', True)])
def test_ssr_memory_checks_current_hosting_tag_and_ignores_historical_tags(monkeypatch, tag_memory, accepted):
    manifest = release.prepare('staging', inputs())
    monkeypatch.setattr(release, 'cloud_functions', lambda *a, **kw: [dict(
        labels={'firebase-functions-codebase': 'firebase-frameworks-' + manifest['project']},
        serviceConfig={'service': 'ssr-site'})])
    monkeypatch.setattr(release, 'hosting', lambda *a, **kw: ssr_hosting_channel(manifest, tag='fh-current'))
    checked = []

    def cloud(_, *args):
        if args[:3] == ('run', 'services', 'describe'):
            return json.dumps({'status': {'traffic': [
                {'revisionName': 'ssr-site-00003-abc', 'percent': 100},
                {'revisionName': 'ssr-site-00002-abc', 'tag': 'fh-current'},
                {'revisionName': 'ssr-site-00001-abc', 'tag': 'fh-historical'}]}})
        assert args[:3] == ('run', 'revisions', 'describe')
        checked.append(args[3])
        memory = tag_memory if args[3] == 'ssr-site-00002-abc' else '512Mi'
        if args[3] == 'ssr-site-00001-abc':
            memory = '256Mi'
        return json.dumps({'metadata': {'name': args[3]}, 'spec': {'containers': [
            {'resources': {'limits': {'memory': memory}}}]}})

    if accepted:
        release.verify_site_memory(manifest, cloud=cloud)
        assert set(checked) == {'ssr-site-00003-abc', 'ssr-site-00002-abc'}
    else:
        with pytest.raises(release.ValidationFailure, match='SSR memory'):
            release.verify_site_memory(manifest, cloud=cloud)


@pytest.mark.parametrize('problem', ['no-release', 'disabled', 'no-config', 'foreign-service', 'foreign-region', 'missing-tag'])
def test_ssr_memory_fails_closed_when_current_hosting_rewrite_cannot_be_resolved(monkeypatch, problem):
    manifest = release.prepare('staging', inputs())
    channel = ssr_hosting_channel(manifest, tag='fh-current')
    if problem == 'no-release':
        channel = {}
    elif problem == 'disabled':
        channel['release']['type'] = 'SITE_DISABLE'
    elif problem == 'no-config':
        del channel['release']['version']['config']
    elif problem in {'foreign-service', 'foreign-region'}:
        run = channel['release']['version']['config']['rewrites'][0]['run']
        run['serviceId' if problem == 'foreign-service' else 'region'] = 'unapproved'
    seen = []

    def hosting(_, path, **kw):
        seen.append(path)
        return channel

    monkeypatch.setattr(release, 'hosting', hosting)
    monkeypatch.setattr(release, 'cloud_functions', lambda *a, **kw: [dict(
        labels={'firebase-functions-codebase': 'firebase-frameworks-' + manifest['project']},
        serviceConfig={'service': 'ssr-site'})])
    monkeypatch.setattr(release, 'gcloud', lambda *a: json.dumps({'status': {'traffic': [
        {'revisionName': 'ssr-site-00003-abc', 'percent': 100}]}}))
    with pytest.raises(release.ValidationFailure, match='current SSR Hosting'):
        release.verify_site_memory(manifest)
    assert seen == ['/channels/live']

def test_preparation_refuses_developer_dotenv_without_opening_it(tmp_path, monkeypatch):
    manifest = release.prepare('staging', inputs())
    (tmp_path / '.env.local').write_text('PRIVATE_SENTINEL_DO_NOT_COPY')
    monkeypatch.setattr(release, 'ROOT', tmp_path)
    with pytest.raises(ValueError, match='existing dotenv files'):
        release.write_configuration(manifest)
    assert not (tmp_path / '.local/release/config.json').exists()


def test_topology_change_requires_controlled_baseline(monkeypatch):
    calls = []
    def execute(args):
        calls.append(args)
        return 'mcp-backend/functions/triggers/jobs_trigger.py\n' if args[1] == 'diff' else ''
    monkeypatch.setattr(release, 'command', execute)
    with pytest.raises(ValueError, match='topology changed'):
        release.verify_topology('a' * 40)
    assert calls[0][:3] == ['git','merge-base','--is-ancestor']


@pytest.mark.parametrize('files,allowed', [
    ('mcp-backend/functions/triggers/jobs_trigger.py\n', True),
    ('mcp-backend/functions/triggers/jobs_trigger.py\nfirebase.json\n', False),
    ('mcp-backend/functions/config/function_secrets.py\n', False),
])
def test_only_trigger_changes_release_without_rollback(monkeypatch, capsys, files, allowed):
    monkeypatch.setattr(release, 'command', lambda args: files if args[1] == 'diff' else '')
    if allowed:
        release.verify_topology('a' * 40, allow_triggers=True)
        assert 'WITHOUT automatic rollback' in capsys.readouterr().out
    else:
        with pytest.raises(ValueError, match='topology changed'):
            release.verify_topology('a' * 40, allow_triggers=True)
    # Rollback and trigger activation keep the strict check.
    with pytest.raises(ValueError, match='topology changed'):
        release.verify_topology('a' * 40)


def test_disabled_previous_secret_version_blocks_rollback_before_traffic(monkeypatch):
    manifest = release.prepare('staging', inputs())
    previous = snapshot(manifest)
    previous['secrets'] = [{'secret':'PAYPAL_CLIENT_SECRET', 'version':'7'}]
    monkeypatch.setattr(release, 'verify_topology', lambda *_, **__: None)
    calls = []
    monkeypatch.setattr(release, 'gcloud', lambda _, *args: calls.append(args) or 'DISABLED')
    with pytest.raises(ValueError, match='previous secret version'):
        release.rollback(previous, manifest)
    assert len(calls) == 1
    assert calls[0][:3] == ('secrets','versions','describe')


def test_release_verifies_active_revisions_after_a_rollback_not_latest_function_metadata(monkeypatch):
    manifest = release.prepare('staging', inputs())
    revision = 'public-api-00001-abc'
    monkeypatch.setattr(release, 'cloud_functions', lambda _, **kwargs:[dict(
        name='deployment_health', labels={'firebase-functions-codebase':'python_codebase'},
        serviceConfig={'service':'public-api', 'environmentVariables':{'MCP_RELEASE_SHA':'b' * 40}})])
    monkeypatch.setattr(release, 'service_state', lambda *args, **kwargs:{'traffic':{revision:100}})
    response = dict(metadata={'name':revision}, spec={'containers':[{'env':[
        {'name':'MCP_BACKEND_TREE','value':manifest['components']['backend']['tree']},
        {'name':'MCP_CONFIG_DIGEST','value':manifest['components']['backend']['digest']},
        {'name':'PAYPAL_CLIENT_SECRET','valueFrom':{'secretKeyRef':{'key':'7'}}}]}]})
    monkeypatch.setattr(release, 'gcloud', lambda *args:json.dumps(response))
    release.verify_function_releases(manifest)
    response['spec']['containers'][0]['env'][0]['value'] = 'b' * 40
    with pytest.raises(ValueError, match='active backend revisions'):
        release.verify_function_releases(manifest)


@pytest.mark.parametrize('kind,accepted', [('DEPLOY', True), ('ROLLBACK', True), ('SITE_DISABLE', False), ('', False)])
def test_snapshot_collects_secret_versions_of_saved_revisions_after_rollback(monkeypatch, kind, accepted):
    manifest = release.prepare('staging', inputs())
    live = healths(manifest)
    monkeypatch.setattr(release, 'fetch_json', lambda url: live['backend'] if 'cloudfunctions' in url else live['site'])
    monkeypatch.setattr(release, 'smoke', lambda _, **kwargs: None)
    monkeypatch.setattr(release, 'verify_topology', lambda *_, **__: None)
    monkeypatch.setattr(release, 'verify_function_releases', lambda _: None)
    records = [dict(name='deployment_health',labels={'firebase-functions-codebase':'python_codebase'},
        serviceConfig={'service':'public-api', 'secretEnvironmentVariables':[{'secret':'PAYPAL_CLIENT_SECRET','version':'8'}]}),
        dict(name='ssrsite',labels={'firebase-functions-codebase':'firebase-frameworks-' + manifest['project']},
        serviceConfig={'service':'ssr-site'})]
    monkeypatch.setattr(release, 'cloud_functions', lambda _:records)
    monkeypatch.setattr(release, 'expected_functions', lambda *args:['deployment_health'])
    monkeypatch.setattr(release, 'service_state', lambda _, service:{'traffic':{service+'-00001-abc':100}})
    monkeypatch.setattr(release, 'verify_revision_secrets', lambda _, revision:
        {('PAYPAL_CLIENT_SECRET','7')} if revision.startswith('public-api') else set())
    monkeypatch.setattr(release, 'hosting', lambda *args:{'releases':[{'type':kind,
        'version':{'name':f"sites/{manifest['project']}/versions/previous-version"}}]})
    checked = []
    monkeypatch.setattr(release, 'verify_secret_versions', lambda snapshot, _:checked.extend(snapshot['secrets']))
    if not accepted:
        with pytest.raises(release.ValidationFailure, match='previous Hosting release'):
            release.snapshot_release(manifest, {})
        return
    result = release.snapshot_release(manifest, {})
    assert result['secrets'] == checked == [{'secret':'PAYPAL_CLIENT_SECRET','version':'7'}]


@pytest.mark.parametrize('names', [[], ['deployment_health', 'unapproved_event']])
def test_staging_snapshot_rejects_inventory_drift_before_revision_checks(monkeypatch, names):
    manifest = release.prepare('staging', inputs())
    monkeypatch.setattr(release, 'read_live', lambda _: healths(manifest))
    monkeypatch.setattr(release, 'verify_topology', lambda *_, **__: None)
    monkeypatch.setattr(release, 'cloud_functions', lambda _: [
        dict(name=name, labels={'firebase-functions-codebase':'python_codebase'}) for name in names])
    monkeypatch.setattr(release, 'expected_functions', lambda *a: ['deployment_health'])
    revision_checks = []
    monkeypatch.setattr(release, 'verify_function_releases', lambda _: revision_checks.append('checked'))
    monkeypatch.setattr(release, 'smoke', lambda *a, **kw: None)
    with pytest.raises(ValueError, match='function inventory changed'):
        release.snapshot_release(manifest, {})
    assert revision_checks == []


def test_active_revision_alias_is_resolved_to_same_project_numeric_secret(monkeypatch):
    manifest = release.prepare('staging', inputs())
    revision = 'public-api-00001-abc'
    data = dict(metadata={'name':revision, 'annotations':{'run.googleapis.com/secrets':
        'provider-key:projects/123456789/secrets/PAYPAL_CLIENT_SECRET'}},spec={'containers':[{'env':[
        {'valueFrom':{'secretKeyRef':{'name':'provider-key','key':'7'}}}]}]})
    monkeypatch.setattr(release, 'gcloud', lambda _, *args:'123456789' if args[0]=='projects' else json.dumps(data))
    assert release.verify_revision_secrets(manifest, revision) == {('PAYPAL_CLIENT_SECRET','7')}
    data['metadata']['annotations']['run.googleapis.com/secrets'] = 'provider-key:projects/foreign/secrets/PAYPAL_CLIENT_SECRET'
    with pytest.raises(ValueError, match='same-project'):
        release.verify_revision_secrets(manifest, revision)


def test_optional_contact_and_logo_settings_are_validated_and_stamped():
    base = release.prepare('production', inputs('production'))
    assert 'CONTACT_MESSAGES_TO_EMAIL' not in base['backend'] and 'MAILERSEND_LOGO_URL' not in base['backend']
    extra = {**inputs('production'), 'CONTACT_MESSAGES_TO_EMAIL': 'staff@example.com',
        'MAILERSEND_LOGO_URL': 'https://example.com/logo.png'}
    manifest = release.prepare('production', extra)
    assert manifest['backend']['CONTACT_MESSAGES_TO_EMAIL'] == 'staff@example.com'
    assert manifest['backend']['MAILERSEND_LOGO_URL'] == 'https://example.com/logo.png'
    assert manifest['components']['backend']['digest'] != base['components']['backend']['digest']
    assert manifest['components']['site']['digest'] == base['components']['site']['digest']
    for key, bad in [('CONTACT_MESSAGES_TO_EMAIL', 'not-an-email'), ('CONTACT_MESSAGES_TO_EMAIL', 'a@b.c,d@e.f'),
                     ('MAILERSEND_LOGO_URL', 'http://example.com/logo.png'), ('MAILERSEND_LOGO_URL', 'javascript:alert(1)')]:
        with pytest.raises(ValueError, match=key):
            release.prepare('production', {**inputs('production'), key: bad})


def test_staging_release_uses_real_providers_and_fake_wallet_without_changing_production():
    manifest = release.prepare('staging', inputs())
    backend = manifest['backend']
    assert {key: backend[key] for key in ['PAYPAL_MODE', 'MAIL_MODE', 'PASS2U_MODE',
        'GENDER_MODE', 'SOUNDCLOUD_MODE']} == dict(PAYPAL_MODE='sandbox', MAIL_MODE='staging',
        PASS2U_MODE='fake', GENDER_MODE='fake', SOUNDCLOUD_MODE='staging')
    assert backend['MAILERSEND_FROM_EMAIL'] == 'hello@example.com'
    assert backend['MAIL_ALLOWED_RECIPIENTS'] == 'test@example.com,admin@example.com'
    assert backend['SOUNDCLOUD_CLIENT_ID'] == 'public-soundcloud-id'
    changed = release.prepare('staging', {**inputs(), 'MAIL_ALLOWED_RECIPIENTS':'other@example.com'})
    assert changed['components']['backend']['digest'] != manifest['components']['backend']['digest']
    assert changed['components']['site']['digest'] == manifest['components']['site']['digest']
    production = release.prepare('production', inputs('production'))
    assert production['backend']['PASS2U_MODE'] == 'live'
    assert 'MAIL_ALLOWED_RECIPIENTS' not in production['backend']


@pytest.mark.parametrize('recipients', ['', '@example.com', '*', 'a@example.com,',
    'valid@example.com,not-an-address', 'a@example.com;other@example.com'])
def test_release_rejects_missing_or_broad_staging_recipients(recipients):
    with pytest.raises(ValueError, match='MAIL_ALLOWED_RECIPIENTS'):
        release.prepare('staging', {**inputs(), 'MAIL_ALLOWED_RECIPIENTS':recipients})


def test_release_preflight_requires_every_active_provider_secret_and_never_wallet(monkeypatch):
    manifest = release.prepare('staging', inputs())
    requested = []
    def cloud(_, *args):
        if args[:2] == ('projects', 'describe'): return manifest['project']
        if args[:3] == ('storage', 'buckets', 'describe'): return manifest['backend']['STORAGE_BUCKET']
        if args[:2] == ('services', 'list'):
            return '\n'.join(name + '.googleapis.com' for name in ['cloudfunctions', 'cloudbuild', 'run',
                'artifactregistry', 'secretmanager', 'firebasehosting', 'eventarc', 'pubsub',
                'firestore', 'storage', 'identitytoolkit', 'cloudscheduler'])
        if args[:3] == ('iam', 'service-accounts', 'describe'): return args[3]
        if args[:3] == ('secrets', 'versions', 'describe'):
            requested.append(args[args.index('--secret') + 1])
            return 'ENABLED'
        if args[:2] == ('secrets', 'get-iam-policy'):
            return json.dumps({'bindings':[{'role':'roles/secretmanager.secretAccessor',
                'members':['serviceAccount:' + manifest['identities']['RUNTIME_SERVICE_ACCOUNT']]}]})
        pytest.fail('Unexpected cloud operation')
    release.cloud_preflight(manifest, cloud=cloud)
    assert set(requested) == {'PAYPAL_CLIENT_SECRET', 'MAILERSEND_API_KEY',
        'SOUNDCLOUD_CLIENT_SECRET'}
    def missing_mail(_, *args):
        if args[:3] == ('secrets', 'versions', 'describe') and 'MAILERSEND_API_KEY' in args:
            return 'DISABLED'
        return cloud(_, *args)
    with pytest.raises(ValueError, match='enabled provider secret version'):
        release.cloud_preflight(manifest, cloud=missing_mail)


def test_release_profile_loads_runtime_and_binds_only_needed_provider_secrets():
    import os
    import subprocess
    import sys
    manifest = release.prepare('staging', inputs())
    env = {key:os.environ[key] for key in ['PATH', 'HOME', 'TMPDIR'] if key in os.environ}
    env.update(manifest['backend'])
    env.update(PAYPAL_CLIENT_SECRET='synthetic-paypal', MAILERSEND_API_KEY='synthetic-mail',
        SOUNDCLOUD_CLIENT_SECRET='synthetic-radio')
    code = """import json
from config.runtime_settings import get_runtime_settings
from config.function_secrets import secrets_for_function
s=get_runtime_settings()
assert s.providers.pass2u.value=='fake'
assert s.providers.mail_allowed_recipients==('test@example.com','admin@example.com')
print(json.dumps({name:[secret.name for secret in secrets_for_function(name)]
for name in ['capture_order_event','create_wallet_pass','on_membership_created',
'admin_create_radio_episode','deployment_health']}))
"""
    result = subprocess.run([sys.executable, '-c', code], env=env,
        cwd=ROOT/'mcp-backend/functions', capture_output=True, text=True, timeout=30)
    assert result.returncode == 0, result.stderr
    assert json.loads(result.stdout) == {
        'capture_order_event':['PAYPAL_CLIENT_SECRET', 'MAILERSEND_API_KEY'],
        'create_wallet_pass':[], 'on_membership_created':['MAILERSEND_API_KEY'],
        'admin_create_radio_episode':['SOUNDCLOUD_CLIENT_SECRET'], 'deployment_health':[]}


@pytest.mark.parametrize('environment', ['staging', 'production'])
@pytest.mark.parametrize('publish', [False, True])
def test_hosting_request_uses_target_project_for_quota(monkeypatch, environment, publish):
    from contextlib import contextmanager
    from io import BytesIO
    from urllib.parse import parse_qs, urlparse

    manifest = release.prepare(environment, inputs(environment))
    calls = []

    def cloud(actual, *args):
        assert actual is manifest
        assert args == ('auth', 'print-access-token')
        return 'example-token'

    @contextmanager
    def open_request(request, timeout):
        calls.append(request)
        assert timeout == 30
        yield BytesIO(b'{"releases": []}')

    monkeypatch.setattr(release, 'urlopen', open_request)
    version = f"sites/{manifest['project']}/versions/example" if publish else None
    path = '/releases' if publish else '/releases?pageSize=1'
    assert release.hosting(manifest, path, version=version, cloud=cloud) == {'releases': []}
    assert len(calls) == 1
    request = calls[0]
    headers = {key.lower():value for key,value in request.header_items()}
    assert headers['x-goog-user-project'] == manifest['project']
    assert headers['authorization'] == 'Bearer example-token'
    parsed = urlparse(request.full_url)
    assert parsed.netloc == 'firebasehosting.googleapis.com'
    assert parsed.path == f"/v1beta1/sites/{manifest['project']}/releases"
    assert request.get_method() == ('POST' if publish else 'GET')
    if publish:
        assert parse_qs(parsed.query) == {'versionName':[version]}
        assert request.data == b'{}'


def test_revision_stamps_are_read_with_full_json_not_a_projection(monkeypatch):
    # gcloud 573 returns no env for `--format=json(spec.containers.env.name,...)`,
    # which made every correct release look mismatched.
    manifest = release.prepare('staging', inputs())
    revision = 'public-api-00001-abc'
    monkeypatch.setattr(release, 'cloud_functions', lambda _, **kwargs:[dict(
        name='deployment_health', labels={'firebase-functions-codebase':'python_codebase'},
        serviceConfig={'service':'public-api'})])
    monkeypatch.setattr(release, 'service_state', lambda *args, **kwargs:{'traffic':{revision:100}})
    response = dict(metadata={'name':revision}, spec={'containers':[{'env':[
        {'name':'MCP_BACKEND_TREE','value':manifest['components']['backend']['tree']},
        {'name':'MCP_CONFIG_DIGEST','value':manifest['components']['backend']['digest']}]}]})
    seen = []
    monkeypatch.setattr(release, 'gcloud', lambda *args: seen.append(args) or json.dumps(response))
    release.verify_function_releases(manifest)
    assert seen and all('--format=json' in call and not any('spec.containers' in str(part) for part in call) for call in seen)


def test_revision_secrets_fail_closed_when_description_has_no_containers_or_references(monkeypatch):
    manifest = release.prepare('staging', inputs())
    revision = 'public-api-00001-abc'
    seen = []
    data = dict(metadata={'name':revision})
    monkeypatch.setattr(release, 'gcloud', lambda _, *args: seen.append(args) or json.dumps(data))
    with pytest.raises(ValueError, match='container configuration'):
        release.verify_revision_secrets(manifest, revision)
    assert '--format=json' in seen[0]
    data = dict(metadata={'name':revision, 'annotations':{'run.googleapis.com/secrets':
        'provider-key:projects/p/secrets/PAYPAL_CLIENT_SECRET'}}, spec={'containers':[{'env':[]}]})
    with pytest.raises(ValueError, match='secret references missing'):
        release.verify_revision_secrets(manifest, revision)


def test_stamp_mismatch_error_never_contains_environment_values(monkeypatch):
    manifest = release.prepare('staging', inputs())
    revision = 'public-api-00001-abc'
    monkeypatch.setattr(release, 'cloud_functions', lambda _, **kwargs:[dict(
        name='x', labels={'firebase-functions-codebase':'python_codebase'}, serviceConfig={'service':'public-api'})])
    monkeypatch.setattr(release, 'service_state', lambda *args, **kwargs:{'traffic':{revision:100}})
    response = dict(metadata={'name':revision}, spec={'containers':[{'env':[
        {'name':'MCP_BACKEND_TREE','value':'b' * 40}, {'name':'API_TOKEN','value':'literal-secret-value'}]}]})
    monkeypatch.setattr(release, 'gcloud', lambda *args:json.dumps(response))
    with pytest.raises(ValueError) as error:
        release.verify_function_releases(manifest)
    assert 'literal-secret-value' not in str(error.value)


def test_release_environment_uses_experiments_not_previews():
    source = (release.ROOT / 'scripts/deployment/release.py').read_text() + \
        (release.ROOT / 'scripts/deployment/bootstrap_staging.py').read_text()
    assert "FIREBASE_CLI_EXPERIMENTS='webframeworks'" in source
    assert 'FIREBASE_CLI_PREVIEWS' not in source


def _preflight_fakes(monkeypatch, manifest):
    monkeypatch.setattr(release, 'github', lambda path: {'total_count': 1, 'branch_policies': [{'name': 'main', 'type': 'branch'}]})
    monkeypatch.setattr(release, 'validate_environment', lambda *args: None)
    monkeypatch.setattr(release, 'command', lambda *args, **kwargs: manifest['sha'] + '\n')


def test_read_only_preflight_skips_only_the_mutation_approvals(monkeypatch):
    manifest = release.prepare('staging', inputs())
    _preflight_fakes(monkeypatch, manifest)
    monkeypatch.delenv('PAYMENT_ROLLOUT_APPROVED', raising=False)
    monkeypatch.delenv('ROLLBACK_BASELINE_VERIFIED', raising=False)
    release.preflight(manifest, read_only=True)
    with pytest.raises(ValueError, match='payment worker compatibility approval'):
        release.preflight(manifest)
    monkeypatch.setenv('PAYMENT_ROLLOUT_APPROVED', 'true')
    with pytest.raises(ValueError, match='rollback proof'):
        release.preflight(manifest)
    # Source and environment protections still apply in read-only mode.
    monkeypatch.setattr(release, 'command', lambda *args, **kwargs: 'b' * 40 + '\n')
    with pytest.raises(ValueError, match='checkout SHA'):
        release.preflight(manifest, read_only=True)


@pytest.mark.parametrize(('environment', 'event', 'proof', 'payment', 'allowed'), [
    ('staging', 'workflow_dispatch', 'true', 'true', True),
    ('staging', 'workflow_dispatch', '', 'true', False),
    ('staging', 'workflow_dispatch', 'false', 'true', False),
    ('staging', 'workflow_dispatch', 'TRUE', 'true', False),
    ('staging', 'push', 'true', 'true', False),
    ('production', 'workflow_dispatch', 'true', 'true', False),
    ('staging', 'workflow_dispatch', 'true', 'false', False),
])
def test_unproven_baseline_allows_only_explicit_manual_staging_proof(
        monkeypatch, environment, event, proof, payment, allowed):
    manifest = release.prepare(environment, inputs(environment))
    _preflight_fakes(monkeypatch, manifest)
    monkeypatch.setenv('ROLLBACK_BASELINE_VERIFIED', 'false')
    monkeypatch.setenv('STAGING_RELEASE_PROOF_APPROVED', proof)
    monkeypatch.setenv('GITHUB_EVENT_NAME', event)
    monkeypatch.setenv('PAYMENT_ROLLOUT_APPROVED', payment)
    if allowed:
        release.preflight(manifest)
        # Proof consent must not disable the trusted checkout check.
        monkeypatch.setattr(release, 'command', lambda *a, **kw: 'b' * 40 + '\n')
        with pytest.raises(ValueError, match='checkout SHA'):
            release.preflight(manifest)
    else:
        with pytest.raises(ValueError):
            release.preflight(manifest)


@pytest.mark.parametrize('environment', ['staging', 'production'])
def test_verified_baseline_retains_ordinary_release_path(monkeypatch, environment):
    manifest = release.prepare(environment, inputs(environment))
    _preflight_fakes(monkeypatch, manifest)
    monkeypatch.setenv('ROLLBACK_BASELINE_VERIFIED', 'true')
    monkeypatch.setenv('PAYMENT_ROLLOUT_APPROVED', 'true')
    monkeypatch.delenv('STAGING_RELEASE_PROOF_APPROVED', raising=False)
    monkeypatch.setenv('GITHUB_EVENT_NAME', 'push')
    release.preflight(manifest)


@pytest.mark.parametrize('operation', ['deploy', 'snapshot', 'rollback'])
def test_read_only_flag_is_rejected_for_mutating_operations(monkeypatch, operation):
    monkeypatch.setattr('sys.argv', ['release.py', operation, '--environment', 'staging', '--read-only'])
    with pytest.raises(ValueError, match='read-only scope'):
        release.main()


def test_verify_access_job_is_manual_read_only_and_needs_no_deploy_flag():
    import yaml
    jobs = yaml.safe_load((ROOT / '.github/workflows/release.yml').read_text())['jobs']
    job = jobs['verify-access']
    assert job['needs'] == ['gate', 'route']
    assert job['if'].split() == ("!cancelled() && needs.gate.result == 'success' && needs.route.result == 'success' && "
        "github.event_name == 'workflow_dispatch' && inputs.operation == 'verify'").split()
    assert job['with'] == {'environment': '${{ inputs.verify_environment }}', 'operation': 'verify'}
    release = yaml.safe_load((ROOT / '.github/workflows/release.yml').read_text())
    trigger = release.get('on', release.get(True))['workflow_dispatch']['inputs']['verify_environment']
    assert trigger['options'] == ['staging', 'production'] and trigger['default'] == 'staging'
    assert 'ENABLE_' not in job['if']
    # No mutating job can start for a verify dispatch.
    for name in ['staging', 'production', 'rollback']:
        assert 'verify' not in jobs[name]['if'].replace('needs.verify', '')
    steps = yaml.safe_load((ROOT / '.github/workflows/deploy-environment.yml').read_text())['jobs']['release']['steps']
    conditions = {step.get('name'): step.get('if') for step in steps}
    assert conditions['Capture verified previous release before mutations'] == "inputs.operation == 'deploy'"
    assert conditions['Preserve rollback snapshot before deployment'] == "inputs.operation == 'deploy'"


def test_component_identity_changes_only_with_its_own_component(synthetic_component_trees):
    base = release.prepare('staging', inputs())
    # An unrelated commit (docs, tooling, tests) changes neither tree.
    other_commit = release.prepare('staging', {**inputs(), 'GITHUB_SHA':'b' * 40})
    assert other_commit['components'] == base['components']
    synthetic_component_trees['mcp-backend/functions'] = 'changed'
    backend_edit = release.prepare('staging', inputs())
    assert backend_edit['components']['backend']['tree'] != base['components']['backend']['tree']
    assert backend_edit['components']['site'] == base['components']['site']
    synthetic_component_trees.clear()
    synthetic_component_trees['mcp-website'] = 'changed'
    site_edit = release.prepare('staging', inputs())
    assert site_edit['components']['site']['tree'] != base['components']['site']['tree']
    assert site_edit['components']['backend'] == base['components']['backend']
    synthetic_component_trees.clear()
    synthetic_component_trees['firebase.json'] = 'changed'
    hosting_config_edit = release.prepare('staging', inputs())
    assert hosting_config_edit['components']['site']['tree'] != base['components']['site']['tree']


def test_plan_names_only_components_that_differ_from_live():
    manifest = release.prepare('staging', inputs())
    live = healths(manifest)
    assert release.plan_release(manifest, live) == {'backend': False, 'site': False}
    older_site_commit = {**live, 'site': {**live['site'], 'release_sha': 'c' * 40}}
    assert release.plan_release(manifest, older_site_commit) == {'backend': False, 'site': False}
    assert release.plan_release(manifest, {**live, 'site': {**live['site'], 'site_tree': 'd' * 64}}) == \
        {'backend': False, 'site': True}
    assert release.plan_release(manifest, {**live, 'backend': {**live['backend'], 'backend_tree': 'd' * 40}}) == \
        {'backend': True, 'site': False}
    assert release.plan_release(manifest, {**live, 'backend': {**live['backend'], 'configuration_digest': 'e' * 64}}) == \
        {'backend': True, 'site': False}


@pytest.mark.parametrize('broken', [None, {}, {'status': 'unversioned'}, {'status': 'ok', 'environment': 'production'}])
@pytest.mark.parametrize('component', ['backend', 'site'])
def test_plan_fails_closed_when_live_identity_is_unreadable_or_foreign(component, broken):
    manifest = release.prepare('staging', inputs())
    live = {**healths(manifest), component: broken}
    with pytest.raises(ValueError, match='identity readable'):
        release.plan_release(manifest, live)


def test_legacy_live_backend_without_a_tree_is_planned_for_update_not_skipped():
    manifest = release.prepare('staging', inputs())
    live = healths(manifest)
    live['backend'] = {'status': 'ok', 'environment': 'staging', 'project_id': manifest['project'],
        'release_sha': 'b' * 40, 'configuration_digest': 'f' * 64}
    assert release.plan_release(manifest, live) == {'backend': True, 'site': False}


@pytest.mark.parametrize('changed,deployed', [
    ({'backend': False, 'site': False}, []), ({'backend': False, 'site': True}, ['hosting']),
    ({'backend': True, 'site': False}, ['backend']), ({'backend': True, 'site': True}, ['backend', 'hosting'])])
def test_release_deploys_only_changed_components_and_always_verifies_all(monkeypatch, changed, deployed):
    manifest = release.prepare('staging', inputs())
    calls = []
    monkeypatch.setattr(release, 'command', lambda args, **kwargs: calls.append(args[-1]))
    monkeypatch.setattr(release, 'serve_latest_revisions', lambda m, targets: calls.append(('traffic', list(targets))))
    monkeypatch.setattr(release, 'verify_function_releases', lambda m: calls.append('verify-functions'))
    monkeypatch.setattr(release, 'verify_trigger_invokers', lambda m: calls.append('verify-triggers'))
    monkeypatch.setattr(release, 'verify_site_memory', lambda m: calls.append('verify-site-memory'), raising=False)
    monkeypatch.setattr(release, 'smoke', lambda m, **kwargs: calls.append(('smoke', kwargs.get('site_sha'))))
    assert release.execute_release(manifest, {}, changed) == deployed
    # Each target is routed to its latest revision BEFORE it is deployed (Hosting tags that revision when it releases),
    # and again afterwards; nothing is touched when nothing was deployed.
    before = [item for target in deployed for item in (('traffic', [target]), target)]
    after = [('traffic', deployed)] if deployed else []
    assert calls == before + after + ['verify-functions', 'verify-triggers', 'verify-site-memory', ('smoke', manifest['sha'] if changed['site'] else None)]


@pytest.mark.parametrize('targets,expected', [(['hosting'], ['ssr-site']), (['backend'], ['public-api']),
                                              (['backend', 'hosting'], ['public-api', 'ssr-site'])])
def test_deploy_moves_only_pinned_services_of_deployed_components_to_latest(monkeypatch, targets, expected):
    manifest = release.prepare('staging', inputs())
    records = [
        dict(name='publicapi', labels={'firebase-functions-codebase': 'python_codebase'},
             serviceConfig={'service': 'public-api'}),
        dict(name='ssrsite', labels={'firebase-functions-codebase': 'firebase-frameworks-' + manifest['project']},
             serviceConfig={'service': 'ssr-site'})]
    monkeypatch.setattr(release, 'cloud_functions', lambda *a, **k: records)
    state = {'public-api': [{'percent': 100, 'revisionName': 'public-api-00003-abc'}],
             'ssr-site': [{'percent': 100, 'revisionName': 'ssr-site-00003-abc'}]}
    calls = []

    def cloud(_, *args):
        if args[:3] == ('run', 'services', 'describe'):
            return json.dumps({'spec': {'traffic': state[args[3]]}})
        calls.append(args)
    release.serve_latest_revisions(manifest, targets, cloud=cloud)
    assert [call[3] for call in calls] == expected
    assert all(call[:3] == ('run', 'services', 'update-traffic') and call[-1] == '--to-latest' for call in calls)


def test_deploy_leaves_services_already_serving_latest_untouched(monkeypatch):
    manifest = release.prepare('staging', inputs())
    monkeypatch.setattr(release, 'cloud_functions', lambda *a, **k: [
        dict(name='ssrsite', labels={'firebase-functions-codebase': 'firebase-frameworks-' + manifest['project']},
             serviceConfig={'service': 'ssr-site'})])
    calls = []

    def cloud(_, *args):
        calls.append(args)
        return json.dumps({'spec': {'traffic': [{'percent': 100, 'latestRevision': True}]}})
    release.serve_latest_revisions(manifest, ['hosting'], cloud=cloud)
    assert all(call[:3] == ('run', 'services', 'describe') for call in calls)


def test_release_manifest_records_deployed_and_skipped(tmp_path, monkeypatch):
    manifest = release.prepare('staging', inputs())
    monkeypatch.setattr(release, 'ROOT', tmp_path)
    release.write_release_manifest(manifest, {'backend': False, 'site': True}, ['hosting'])
    record = json.loads((tmp_path / '.local/release/release-staging.json').read_text())
    assert record['deployed'] == ['hosting'] and record['skipped'] == ['backend']
    assert record['commit'] == manifest['sha'] and record['components'] == manifest['components']


def test_workflow_plans_before_any_snapshot_and_publishes_the_manifest_only_on_success():
    import yaml
    steps = yaml.safe_load((ROOT / '.github/workflows/deploy-environment.yml').read_text())['jobs']['release']['steps']
    names = [step.get('name', '') for step in steps]
    plan = next(i for i, name in enumerate(names) if name.startswith('Show release plan'))
    snapshot_step = names.index('Capture verified previous release before mutations')
    assert plan < snapshot_step
    assert steps[plan]['if'] == "inputs.operation == 'deploy'"
    assert 'release.py plan' in steps[plan]['run']
    publish = next(step for step in steps if step.get('name', '').startswith('Publish release manifest'))
    assert publish['if'] == "success() && inputs.operation == 'deploy'"
    assert publish['with']['path'] == '.local/release/release-${{ inputs.environment }}.json'
    assert steps.index(publish) > names.index('Deploy or restore immutable revisions and verify release')


def test_component_trees_resolve_against_real_git():
    # "HEAD" is a symbolic revision, so the synthetic fixture lets it through to real git.
    backend, site = release.component_trees('HEAD')
    assert re.fullmatch('[0-9a-f]{40}', backend) and re.fullmatch('[0-9a-f]{64}', site)
    assert backend != site[:40]


def _stale_fakes(monkeypatch, manifest, pinned_version):
    def gcloud(_, *args):
        assert args[:4] == ('secrets', 'versions', 'describe', 'latest')
        return f'projects/1/secrets/{args[5]}/versions/8\n'
    monkeypatch.setattr(release, 'gcloud', gcloud)
    monkeypatch.setattr(release, 'cloud_functions', lambda _: [dict(name='f',
        labels={'firebase-functions-codebase':'python_codebase'}, serviceConfig={'service':'public-api'})])
    monkeypatch.setattr(release, 'service_state', lambda *a, **k: {'traffic':{'public-api-00001-abc':100}})
    monkeypatch.setattr(release, 'verify_revision_secrets',
        lambda *_: {('PAYPAL_CLIENT_SECRET', pinned_version), ('UNRELATED_SECRET', '1')})


def test_rotated_secret_marks_an_unchanged_backend_for_update(monkeypatch):
    manifest = release.prepare('staging', inputs())
    _stale_fakes(monkeypatch, manifest, '7')
    assert release.stale_secret_versions(manifest) == ['PAYPAL_CLIENT_SECRET']


def test_current_secret_versions_leave_the_backend_alone(monkeypatch):
    manifest = release.prepare('staging', inputs())
    _stale_fakes(monkeypatch, manifest, '8')
    assert release.stale_secret_versions(manifest) == []


def test_every_deployment_job_depends_on_the_ci_gate_and_cloud_identity_stays_out_of_ci():
    import yaml
    jobs = yaml.safe_load((ROOT / '.github/workflows/release.yml').read_text())['jobs']
    for name in ['staging', 'verify-access', 'rollback']:
        assert jobs[name]['needs'] == ['gate', 'route']
    assert jobs['production']['needs'] == ['gate', 'route', 'staging', 'production-gate']
    # The suite is skipped only with proof, and the gate passes only when it ran or was provably reused.
    assert jobs['verify']['if'] == "needs.evidence.outputs.reuse != 'true'"
    assert jobs['gate']['needs'] == ['evidence', 'verify']
    assert "needs.verify.result == 'success'" in jobs['gate']['if']
    assert "needs.evidence.outputs.reuse == 'true'" in jobs['gate']['if']
    # The evidence job reads GitHub metadata only: no cloud identity, no write permission.
    assert jobs['evidence']['permissions'] == {'contents': 'read', 'actions': 'read', 'pull-requests': 'read'}
    assert 'id-token' not in json.dumps(jobs['evidence']) and 'id-token' not in json.dumps(jobs['gate'])


def test_deploy_validates_before_any_snapshot_and_api_scenarios_follow_the_backend_scope():
    import yaml
    steps = yaml.safe_load((ROOT / '.github/workflows/deploy-environment.yml').read_text())['jobs']['release']['steps']
    names = [step.get('name') for step in steps]
    check = names.index('Validate the deploy before any snapshot (dry run, writes nothing)')
    assert check < names.index('Capture verified previous release before mutations')
    assert steps[check]['if'] == "inputs.operation == 'deploy'" and ' check ' in steps[check]['run']
    pr = yaml.safe_load((ROOT / '.github/workflows/pr.yml').read_text())['jobs']['verify']['steps']
    by_name = {step.get('name'): step for step in pr}
    assert by_name['Controlled synthetic API and statistics scenarios']['if'] == "steps.scope.outputs.api == 'true'"
    assert 'mcp-backend/' in by_name['Decide whether the backend scenarios apply']['run']


def test_check_runs_the_backend_dry_run_only_when_the_backend_will_deploy(monkeypatch, capsys):
    manifest = release.prepare('staging', inputs())
    monkeypatch.setattr('sys.argv', ['release.py', 'check', '--environment', 'staging'])
    monkeypatch.setattr(release, 'prepare', lambda *a: manifest)
    monkeypatch.setattr(release, 'preflight', lambda *a, **kw: None)
    monkeypatch.setattr(release, 'release_environment', lambda _: {'GOOGLE_APPLICATION_CREDENTIALS': 'synthetic'})
    monkeypatch.setattr(release, 'cloud_preflight', lambda _: None)
    monkeypatch.setattr(release, 'read_live', lambda _: {})
    for name in ['snapshot_release', 'execute_release', 'rollback', 'write_configuration']:
        monkeypatch.setattr(release, name, lambda *a, **kw: pytest.fail('check must not mutate'))
    for backend, stale, expected in [(True, [], ['validate', 'backend-check']), (False, ['SECRET'], ['validate', 'backend-check']),
                                     (False, [], ['validate'])]:
        calls = []
        monkeypatch.setattr(release, 'command', lambda args, **kw: calls.append(args[2]) or '')
        monkeypatch.setattr(release, 'plan_release', lambda *a, backend=backend: {'backend': backend, 'site': True})
        monkeypatch.setattr(release, 'stale_secret_versions', lambda _, stale=stale: stale)
        release.main()
        assert calls == expected
    assert 'dry run) passed' in capsys.readouterr().out


@pytest.mark.parametrize('backend,expected', [(True, ['validate', 'probe', 'backend-check']), (False, ['validate'])])
def test_production_check_tests_permissions_before_a_backend_deploy(monkeypatch, tmp_path, backend, expected):
    manifest = release.prepare('production', inputs('production'))
    monkeypatch.setattr(release, 'ROOT', tmp_path)
    monkeypatch.setattr('sys.argv', ['release.py', 'check', '--environment', 'production'])
    monkeypatch.setattr(release, 'prepare', lambda *a: manifest)
    monkeypatch.setattr(release, 'preflight', lambda *a, **kw: None)
    monkeypatch.setattr(release, 'release_environment', lambda _: {'GOOGLE_APPLICATION_CREDENTIALS': 'synthetic'})
    monkeypatch.setattr(release, 'cloud_preflight', lambda _: None)
    monkeypatch.setattr(release, 'read_live', lambda _: {})
    monkeypatch.setattr(release, 'plan_release', lambda *a: {'backend': backend, 'site': True})
    monkeypatch.setattr(release, 'stale_secret_versions', lambda _: [])
    calls = []
    monkeypatch.setattr(release, 'command', lambda args, **kw: calls.append(args[2]) or '')
    release.main()
    assert calls == expected

    def denied(args, **kw):
        calls.append(args[2])
        if args[2] == 'probe':
            raise release.ValidationFailure('permission')
        return ''

    calls.clear()
    monkeypatch.setattr(release, 'command', denied)
    if backend:
        with pytest.raises(release.ValidationFailure):
            release.main()
        assert calls == ['validate', 'probe']


def test_deployment_jobs_run_after_a_reused_suite_and_never_after_a_failed_or_cancelled_gate():
    import yaml
    jobs = yaml.safe_load((ROOT / '.github/workflows/release.yml').read_text())['jobs']
    # `verify` is skipped when the suite is reused; GitHub would skip everything downstream unless the gate is explicit.
    for name in ['staging', 'verify-access', 'rollback']:
        condition = ' '.join(jobs[name]['if'].split())
        assert condition.startswith("!cancelled() && needs.gate.result == 'success'")
    assert jobs['production']['if'].startswith('!cancelled() &&')
    assert "needs.staging.result == 'success'" in jobs['production']['if']
    assert "vars.ENABLE_STAGING_DEPLOY == 'true'" in jobs['staging']['if']


def _scoped_fixture(monkeypatch, manifest):
    live = healths(manifest)
    monkeypatch.setattr(release, 'fetch_json', lambda url: live['backend'] if 'cloudfunctions' in url else live['site'])
    monkeypatch.setattr(release, 'smoke', lambda *a, **kw: None)
    monkeypatch.setattr(release, 'verify_topology', lambda *_, **__: None)
    records = [dict(name='deployment_health', labels={'firebase-functions-codebase': 'python_codebase'},
        serviceConfig={'service': 'public-api'}),
        dict(name='ssrsite', labels={'firebase-functions-codebase': 'firebase-frameworks-' + manifest['project']},
        serviceConfig={'service': 'ssr-site'})]
    monkeypatch.setattr(release, 'cloud_functions', lambda _: records)
    monkeypatch.setattr(release, 'expected_functions', lambda *a: ['deployment_health'])
    monkeypatch.setattr(release, 'hosting', lambda *a, **kw: {'releases': [{'type': 'DEPLOY',
        'version': {'name': f"sites/{manifest['project']}/versions/previous-version"}}]})
    monkeypatch.setattr(release, 'verify_secret_versions', lambda *a: None)
    states, secrets, backend_checks = [], [], []
    monkeypatch.setattr(release, 'service_state', lambda _, service: states.append(service) or
        {'traffic': {service + '-00001-abc': 100}})
    monkeypatch.setattr(release, 'verify_revision_secrets', lambda _, revision: secrets.append(revision) or set())
    monkeypatch.setattr(release, 'verify_function_releases', lambda _: backend_checks.append('checked'))
    return states, secrets, backend_checks


@pytest.mark.parametrize('scope,services,backend_checked', [
    ({'backend': False, 'site': True}, ['ssr-site'], False),
    ({'backend': True, 'site': False}, ['public-api'], True),
    ({'backend': True, 'site': True}, ['public-api', 'ssr-site'], True),
    ({'backend': False, 'site': False}, [], False)])
def test_snapshot_covers_only_the_components_the_release_changes(monkeypatch, scope, services, backend_checked):
    manifest = release.prepare('staging', inputs())
    states, secrets, backend_checks = _scoped_fixture(monkeypatch, manifest)
    result = release.snapshot_release(manifest, {}, scope)
    assert sorted(result['services']) == sorted(states) == services
    assert (backend_checks == ['checked']) is backend_checked
    assert result['schema'] == 3 and result['scope'] == [c for c in ('backend', 'site') if scope[c]]
    release.validate_snapshot(result, manifest)
    # The Hosting baseline is always captured; it is one read.
    assert result['hosting_version'].endswith('previous-version')


def test_rollback_restores_only_the_snapshot_scope_and_ignores_other_services(monkeypatch):
    manifest = release.prepare('staging', inputs())
    monkeypatch.setattr(release, 'verify_topology', lambda *_, **__: None)
    states, secrets, _ = _scoped_fixture(monkeypatch, manifest)
    previous = {**snapshot(manifest), 'schema': 3, 'scope': ['site'],
        'services': {'ssr-site': {'traffic': {'ssr-site-00001-abc': 100}}}}
    calls = []
    monkeypatch.setattr(release, 'gcloud', lambda _, *args: calls.append(args))
    monkeypatch.setattr(release, 'active_hosting_version', lambda _: previous['hosting_version'])
    release.rollback(previous, manifest)
    assert [call[3] for call in calls] == ['ssr-site']
    assert secrets == ['ssr-site-00001-abc']
    # A scoped snapshot must still match the live inventory of its own component.
    previous['services'] = {'other-site': {'traffic': {'other-site-00001-abc': 100}}}
    with pytest.raises(ValueError, match='rollback service inventory'):
        release.rollback(previous, manifest)


def test_snapshot_scope_is_validated_and_empty_scope_has_nothing_to_restore():
    manifest = release.prepare('staging', inputs())
    previous = {**snapshot(manifest), 'schema': 3}
    for scope in (['backend', 'backend'], ['database'], 'backend', None):
        with pytest.raises(ValueError):
            release.validate_snapshot({**previous, 'scope': scope}, manifest)
    release.validate_snapshot({**previous, 'scope': [], 'services': {}}, manifest)
    with pytest.raises(ValueError):
        release.validate_snapshot({**previous, 'scope': ['site'], 'services': {}}, manifest)
    assert release.snapshot_scope(snapshot(manifest)) == {'backend', 'site'}


def test_check_records_the_scope_and_snapshot_and_deploy_refuse_live_drift(monkeypatch, tmp_path):
    manifest = release.prepare('staging', inputs())
    monkeypatch.setattr(release, 'ROOT', tmp_path)
    monkeypatch.setattr('sys.argv', ['release.py', 'check', '--environment', 'staging'])
    monkeypatch.setattr(release, 'prepare', lambda *a: manifest)
    monkeypatch.setattr(release, 'preflight', lambda *a, **kw: None)
    monkeypatch.setattr(release, 'release_environment', lambda _: {'GOOGLE_APPLICATION_CREDENTIALS': 'synthetic'})
    monkeypatch.setattr(release, 'cloud_preflight', lambda _: None)
    monkeypatch.setattr(release, 'read_live', lambda _: {})
    monkeypatch.setattr(release, 'command', lambda *a, **kw: '')
    monkeypatch.setattr(release, 'plan_release', lambda *a: {'backend': False, 'site': True})
    monkeypatch.setattr(release, 'stale_secret_versions', lambda _: [])
    release.main()
    assert release.read_scope(manifest) == {'backend': False, 'site': True}
    # Live state now also wants a backend deploy: the recorded scope no longer covers it.
    with pytest.raises(release.ValidationFailure, match='changed since the pre-deploy check'):
        release.require_within_scope({'backend': True, 'site': True}, release.read_scope(manifest))
    release.require_within_scope({'backend': False, 'site': True}, release.read_scope(manifest))
    path = tmp_path / '.local/release/scope.json'
    recorded = json.loads(path.read_text())
    for update in [dict(scope={'backend': 'yes', 'site': True}), dict(environment='production'), dict(sha='f' * 40)]:
        path.write_text(json.dumps({**recorded, **update}))
        with pytest.raises(ValueError):
            release.read_scope(manifest)
    path.unlink()
    with pytest.raises(FileNotFoundError):
        release.read_scope(manifest)


def test_deploy_executes_exactly_the_snapshot_scope(monkeypatch, tmp_path):
    manifest = release.prepare('staging', inputs())
    monkeypatch.setattr(release, 'ROOT', tmp_path)
    scratch = tmp_path / '.local/release'
    scratch.mkdir(parents=True)
    # A stale-secret backend release: the live identity says "unchanged", the recorded scope says "backend".
    (scratch / 'snapshot.json').write_text(json.dumps({**snapshot(manifest), 'schema': 3, 'scope': ['backend']}))
    (scratch / 'config.json').write_text(json.dumps(manifest))
    monkeypatch.setattr('sys.argv', ['release.py', 'deploy', '--environment', 'staging'])
    monkeypatch.setattr(release, 'prepare', lambda *a: manifest)
    monkeypatch.setattr(release, 'preflight', lambda *a, **kw: None)
    monkeypatch.setattr(release, 'release_environment', lambda _: {'GOOGLE_APPLICATION_CREDENTIALS': 'synthetic'})
    monkeypatch.setattr(release, 'command', lambda *a, **kw: '')
    monkeypatch.setattr(release, 'cloud_preflight', lambda _: None)
    monkeypatch.setattr(release, 'read_live', lambda _: healths(manifest))
    monkeypatch.setattr(release, 'stale_secret_versions', lambda _: pytest.fail('stale scan runs once, in check'))
    seen = []
    monkeypatch.setattr(release, 'execute_release', lambda m, e, changed: seen.append(changed) or ['backend'])
    release.main()
    assert seen == [{'backend': True, 'site': False}]


@pytest.mark.parametrize('scope', [['backend'], []])
def test_backend_only_rollback_never_moves_hosting_or_checks_the_site(monkeypatch, scope):
    manifest = release.prepare('staging', inputs())
    monkeypatch.setattr(release, 'verify_topology', lambda *_, **__: None)
    _scoped_fixture(monkeypatch, manifest)
    services = {'public-api': {'traffic': {'public-api-00001-abc': 100}}} if scope else {}
    previous = {**snapshot(manifest), 'schema': 3, 'scope': scope, 'services': services}
    monkeypatch.setattr(release, 'gcloud', lambda *a: None)
    monkeypatch.setattr(release, 'hosting', lambda *a, **kw: pytest.fail('Hosting must not move'))
    monkeypatch.setattr(release, 'active_hosting_version', lambda *a: pytest.fail('Hosting must not be read'))
    seen = []
    monkeypatch.setattr(release, 'smoke', lambda m, **kw: seen.append((kw['site_sha'], set(kw['components']))))
    release.rollback(previous, manifest)
    assert seen == [(None, set(scope))]


def test_schema_two_snapshot_still_restores_both_components(monkeypatch):
    manifest = release.prepare('staging', inputs())
    monkeypatch.setattr(release, 'verify_topology', lambda *_, **__: None)
    _scoped_fixture(monkeypatch, manifest)
    previous = {**snapshot(manifest), 'services': {'public-api': {'traffic': {'public-api-00001-abc': 100}},
        'ssr-site': {'traffic': {'ssr-site-00001-abc': 100}}}}
    monkeypatch.setattr(release, 'gcloud', lambda *a: None)
    monkeypatch.setattr(release, 'active_hosting_version', lambda *a: previous['hosting_version'])
    seen = []
    monkeypatch.setattr(release, 'smoke', lambda m, **kw: seen.append((kw['site_sha'], set(kw['components']))))
    release.rollback(previous, manifest)
    assert seen == [(previous['sha'], {'backend', 'site'})]


def _trigger_cloud(manifest, functions, policies):
    """Fake gcloud: `functions list` returns the given records, `run services get-iam-policy <service>` the given policy."""
    calls = []

    def cloud(_, *args):
        calls.append(args)
        if args[:2] == ('functions', 'list'):
            return json.dumps(functions)
        if args[:3] == ('run', 'services', 'get-iam-policy'):
            return json.dumps({'bindings': policies.get(args[3], [])})
        raise AssertionError(args)
    return cloud, calls


def test_every_event_function_must_let_its_trigger_account_invoke_it():
    manifest = release.prepare('staging', inputs())
    account = manifest['identities']['RUNTIME_SERVICE_ACCOUNT']
    python = {'firebase-functions-codebase': 'python_codebase'}
    functions = [dict(name='on_purchase_written', labels=python, eventTrigger={'serviceAccountEmail': account},
                      serviceConfig={'service': 'on-purchase-written'}),
                 dict(name='get_event', labels=python, serviceConfig={'service': 'get-event'}),            # HTTP: not checked
                 dict(name='ssr', labels={'firebase-functions-codebase': 'firebase-frameworks-' + manifest['project']},
                      eventTrigger={'serviceAccountEmail': account}, serviceConfig={'service': 'ssr'})]   # not the backend
    good = {'on-purchase-written': [{'role': 'roles/run.invoker', 'members': ['serviceAccount:' + account]}]}
    cloud, calls = _trigger_cloud(manifest, functions, good)
    assert release.verify_trigger_invokers(manifest, cloud=cloud) == 1
    assert [c for c in calls if c[:3] == ('run', 'services', 'get-iam-policy')] == [
        ('run', 'services', 'get-iam-policy', 'on-purchase-written', '--region', release.REGION, '--format=json(bindings)')]
    for bad in [{},                                                                                          # no invoker at all (the 403 incident)
                {'on-purchase-written': [{'role': 'roles/run.invoker', 'members': ['allUsers']}]},            # wrong member
                {'on-purchase-written': [{'role': 'roles/run.invoker', 'members': ['serviceAccount:' + account],
                                          'condition': {'title': 'x'}}]},                                      # conditional
                {'on-purchase-written': [{'role': 'roles/run.viewer', 'members': ['serviceAccount:' + account]}]}]:  # wrong role
        cloud, _ = _trigger_cloud(manifest, functions, bad)
        with pytest.raises(ValueError, match='event trigger account may invoke its service'):
            release.verify_trigger_invokers(manifest, cloud=cloud)


def test_trigger_account_must_belong_to_the_project_and_nothing_to_check_is_fine():
    manifest = release.prepare('staging', inputs())
    python = {'firebase-functions-codebase': 'python_codebase'}
    cloud, calls = _trigger_cloud(manifest, [dict(name='get_event', labels=python, serviceConfig={'service': 'get-event'})], {})
    assert release.verify_trigger_invokers(manifest, cloud=cloud) == 0 and len(calls) == 1
    for account in ['', 'someone@other-project.iam.gserviceaccount.com', 'not-an-account']:
        cloud, _ = _trigger_cloud(manifest, [dict(name='w', labels=python, eventTrigger={'serviceAccountEmail': account},
                                                 serviceConfig={'service': 'w'})], {})
        with pytest.raises(ValueError, match='event trigger service and account'):
            release.verify_trigger_invokers(manifest, cloud=cloud)


@pytest.mark.parametrize('bad', [None, 'wrong_url', 'public', 'wrong_invoker'])
def test_checkout_task_worker_must_match_private_cloud_run_service(bad):
    manifest = release.prepare('staging', inputs())
    target = 'https://check-interrupted-checkout-synthetic-uc.a.run.app'
    manifest['backend']['MCP_CHECKOUT_TASK_URL'] = target
    member = 'serviceAccount:checkout-task-invoker@' + manifest['project'] + '.iam.gserviceaccount.com'

    def cloud(_manifest, product, *args):
        if product == 'functions':
            assert args[:2] == ('describe', 'check_interrupted_checkout')
            return json.dumps({'serviceConfig': {
                'uri': target if bad != 'wrong_url' else 'https://other.run.app',
                'service': 'projects/staging/locations/us-central1/services/check-interrupted-checkout',
            }})
        assert product == 'run'
        return json.dumps({'bindings': [{
            'role': 'roles/run.invoker',
            'members': ([member, 'allUsers'] if bad == 'public'
                        else ['serviceAccount:other@example.com'] if bad == 'wrong_invoker' else [member]),
        }]})

    if bad:
        with pytest.raises(release.ValidationFailure):
            release.verify_checkout_worker_identity(manifest, cloud=cloud)
    else:
        release.verify_checkout_worker_identity(manifest, cloud=cloud)
