"""Offline boundaries of the staging trigger activation; no owner credentials, cloud calls or deployment."""
import json
from pathlib import Path
import subprocess
import sys

import pytest
from test_bootstrap_staging import environment

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts/deployment'))
import activate_staging_triggers as activate  # noqa: E402

TRIGGERS = list(activate.TRIGGERS)
ENDPOINTS = [dict(id='get_event', kind='http'), dict(id='nightly', kind='schedule')] + [
    dict(id=name, kind='event') for name in TRIGGERS]
NUMBER = activate.PROJECT_NUMBER
SERVICE_IDENTITIES = [dict(service=service + '.googleapis.com',
    email=f'service-{NUMBER}@gcp-sa-{service}.iam.gserviceaccount.com') for service in ['pubsub', 'eventarc']]


def manifest_for(env=None):
    return activate.prepare(env or environment(), ENDPOINTS)


def agent(name):
    return f'serviceAccount:service-{NUMBER}@{name}.iam.gserviceaccount.com'


def staging_policy(manifest, *, complete=False):
    """The staging project policy read on 30/11/2026, reduced to the bindings that matter here."""
    bindings = [dict(role='roles/cloudfunctions.standardServiceAgent', members=[agent('gcf-admin-robot')]),
        dict(role='roles/cloudbuild.serviceAgent', members=[agent('gcp-sa-cloudbuild')]),
        dict(role='roles/editor', members=[f'serviceAccount:{NUMBER}-compute@developer.gserviceaccount.com']),
        dict(role='roles/datastore.user', members=['serviceAccount:' + manifest['identities']['RUNTIME_SERVICE_ACCOUNT']],
             condition={'title': 'synthetic'})]
    if complete:
        bindings += [dict(role='roles/eventarc.serviceAgent', members=[agent('gcp-sa-eventarc')]),
            dict(role='roles/pubsub.serviceAgent', members=[agent('gcp-sa-pubsub')]),
            dict(role='roles/eventarc.eventReceiver', members=['serviceAccount:' + manifest['identities']['RUNTIME_SERVICE_ACCOUNT']])]
    return {'bindings': bindings}


EXPECTED_BINDINGS = lambda manifest: [
    dict(role='roles/eventarc.serviceAgent', member=agent('gcp-sa-eventarc')),
    dict(role='roles/pubsub.serviceAgent', member=agent('gcp-sa-pubsub')),
    dict(role='roles/eventarc.eventReceiver', member='serviceAccount:' + manifest['identities']['RUNTIME_SERVICE_ACCOUNT'])]


def function_rows(manifest, python=('get_event',), *, trigger_account=None):
    ids = manifest['identities']
    build = f"projects/{manifest['project']}/serviceAccounts/" + ids['BUILD_SERVICE_ACCOUNT']
    rows = []
    for name in python:
        row = dict(name=f"projects/{manifest['project']}/locations/us-central1/functions/{name}",
            labels={'firebase-functions-codebase': 'python_codebase'}, buildConfig={'serviceAccount': build},
            serviceConfig={'serviceAccountEmail': ids['RUNTIME_SERVICE_ACCOUNT'],
                           'service': f"projects/{manifest['project']}/locations/us-central1/services/" + activate.service_name(name)})
        if name in TRIGGERS:
            row['eventTrigger'] = {'serviceAccountEmail': trigger_account or ids['RUNTIME_SERVICE_ACCOUNT']}
        rows.append(row)
    rows.append(dict(name=f"projects/{manifest['project']}/locations/us-central1/functions/ssrsite",
        labels={'firebase-functions-codebase': 'firebase-frameworks-' + manifest['project']}, buildConfig={'serviceAccount': build},
        serviceConfig={'serviceAccountEmail': ids['WEB_RUNTIME_SERVICE_ACCOUNT']}))
    return rows


class Cloud:
    """Fake operator gcloud: answers reads from a mutable state and records every write."""
    def __init__(self, manifest, *, python=('get_event',), policy=None, eventarc=()):
        self.manifest, self.python, self.writes = manifest, list(python), []
        self.policy = policy or staging_policy(manifest)
        self.eventarc = list(eventarc)

    def __call__(self, manifest, *args):
        assert manifest['project'] == 'mcp-website-dev-39539'
        if args[:2] == ('functions', 'list'):
            return json.dumps(function_rows(self.manifest, self.python))
        if args[:3] == ('eventarc', 'triggers', 'list'):
            return json.dumps(self.eventarc)
        if args[:3] == ('artifacts', 'repositories', 'describe'):
            return json.dumps({'name': f"projects/{manifest['project']}/locations/us-central1/repositories/gcf-artifacts",
                               'labels': {'firebase-functions-cleanup-opted-out': 'true'}})
        if args[:2] == ('projects', 'get-iam-policy'):
            return json.dumps(self.policy)
        self.writes.append(args)
        if args[:2] == ('functions', 'delete'):
            self.python.remove(args[2])
        return ''


@pytest.fixture
def offline(monkeypatch, tmp_path):
    """Live identity equal to this commit; topology unchanged; no real cloud, CLI or sleeping."""
    monkeypatch.setattr(activate, 'ROOT', tmp_path)
    (tmp_path / '.local/release').mkdir(parents=True)
    monkeypatch.setattr(activate.release, 'cloud_preflight', lambda *a, **k: None)
    monkeypatch.setattr(activate.release, 'read_live', lambda manifest: {'backend': {}, 'site': {'release_sha': 'b' * 40}})
    monkeypatch.setattr(activate.release, 'plan_release', lambda manifest, live: {'backend': False, 'site': True})
    topology = []
    monkeypatch.setattr(activate.release, 'verify_topology', topology.append)
    monkeypatch.setattr(activate.release, 'verify_function_releases', lambda *a, **k: None)
    monkeypatch.setattr(activate.time, 'sleep', lambda seconds: None)
    return tmp_path, topology


def test_prepare_requires_exactly_the_eight_approved_triggers_in_the_code():
    manifest = manifest_for()
    assert manifest['triggers'] == TRIGGERS and len(TRIGGERS) == 8
    for endpoints in [ENDPOINTS[:-1], ENDPOINTS + [dict(id='on_extra_written', kind='event')],
                      [row if row['id'] != TRIGGERS[0] else dict(id=TRIGGERS[0], kind='schedule') for row in ENDPOINTS]]:
        with pytest.raises(ValueError, match='8 approved Firestore triggers'):
            activate.prepare(environment(), endpoints)


def test_real_code_has_the_approved_triggers_and_the_pinned_cli_selects_exactly_them():
    endpoints = activate.bootstrap.discover_endpoints()
    assert sorted(row['id'] for row in endpoints if row['kind'] == 'event') == sorted(TRIGGERS)
    result = subprocess.run(['node', str(ROOT / 'scripts/deployment/firebase-triggers.cjs'), 'selectors'],
        input=json.dumps(endpoints), capture_output=True, text=True)
    assert result.returncode == 0
    assert result.stdout.strip() == ','.join('functions:python_codebase:' + name for name in sorted(TRIGGERS))


def test_source_is_the_clean_pushed_approved_commit_of_this_repository():
    valid = dict(sha='a' * 40, clean=True, pushed=True, origin='git@github.com:Vittorix99/mcp-website.git')
    activate.validate_source(environment(), **valid)
    for update in [dict(sha='b' * 40), dict(clean=False), dict(pushed=False), dict(origin='https://github.com/x/y.git')]:
        with pytest.raises(ValueError):
            activate.validate_source(environment(), **{**valid, **update})


def test_missing_bindings_are_only_the_targeted_ones_never_default_account_grants():
    manifest = manifest_for()
    required = activate.required_bindings(manifest)
    assert activate.missing_bindings(staging_policy(manifest), required) == EXPECTED_BINDINGS(manifest)
    assert activate.missing_bindings(staging_policy(manifest, complete=True), required) == []
    proposed = json.dumps(activate.missing_bindings(staging_policy(manifest), required))
    for default in ['-compute@developer', '@appspot', 'run.invoker', 'serviceAccountTokenCreator']:
        assert default not in proposed
    # A conditional binding does not count; a missing Functions or Cloud Build agent is not this tool's to grant.
    conditional = staging_policy(manifest, complete=True)
    conditional['bindings'][-1]['condition'] = {'title': 'synthetic'}
    assert activate.missing_bindings(conditional, required) == EXPECTED_BINDINGS(manifest)[2:]
    without_agent = staging_policy(manifest)
    without_agent['bindings'] = without_agent['bindings'][1:]
    with pytest.raises(ValueError, match='already provisioned'):
        activate.missing_bindings(without_agent, required)


@pytest.mark.parametrize('component,accepted', [('site', True), ('backend', False)])
def test_current_release_identity_guard_allows_site_drift_but_refuses_backend_drift(monkeypatch, component, accepted):
    from test_deployment_release import healths
    manifest = manifest_for()
    live = healths(manifest)
    live['site']['release_sha'] = 'b' * 40
    live[component]['configuration_digest'] = 'f' * 64
    monkeypatch.setattr(activate.release, 'cloud_preflight', lambda *a, **k: None)
    monkeypatch.setattr(activate.release, 'read_live', lambda _: live)
    topology = []
    monkeypatch.setattr(activate.release, 'verify_topology', topology.append)
    # Exercise the real plan_release contract with the current bootstrap/public configuration,
    # whose site digest includes SSR memory. Creating backend triggers does not deploy the site.
    if accepted:
        plan = activate.read_checks(manifest, Cloud(manifest), stamps=False)
        assert plan['backend'] == manifest['components']['backend']
        assert topology == ['b' * 40]
    else:
        with pytest.raises(ValueError, match='live staging backend identity'):
            activate.read_checks(manifest, Cloud(manifest), stamps=False)
        assert topology == []


def test_required_bindings_match_the_cli_guard():
    manifest = manifest_for()
    script = ("const {requiredProjectBindings}=require('./scripts/deployment/cli-guards.cjs');"
        "const m=JSON.parse(require('fs').readFileSync(0,'utf8'));"
        f"console.log(JSON.stringify(requiredProjectBindings(m,'{NUMBER}',[{{eventTrigger:{{}}}}])))")
    result = subprocess.run(['node', '-e', script], cwd=ROOT, input=json.dumps(manifest), capture_output=True, text=True)
    assert result.returncode == 0
    guard = [(tuple(row['role']) if isinstance(row['role'], list) else (row['role'],), row['members'][0])
        for row in json.loads(result.stdout)]
    assert guard == activate.required_bindings(manifest)


def test_read_checks_produce_the_exact_plan_and_refuse_partial_or_foreign_states(offline, monkeypatch):
    _, topology = offline
    manifest = manifest_for()
    plan = activate.read_checks(manifest, Cloud(manifest), stamps=True)
    runtime = 'serviceAccount:' + manifest['identities']['RUNTIME_SERVICE_ACCOUNT']
    assert plan['create'] == TRIGGERS
    assert plan['service_identities'] == SERVICE_IDENTITIES
    assert plan['identity_rollback'] == 'Google-owned service identities persist; removal does not delete them.'
    assert plan['project_bindings'] == EXPECTED_BINDINGS(manifest)
    assert plan['service_bindings'] == [dict(service=name.replace('_', '-'), role='roles/run.invoker', member=runtime)
        for name in TRIGGERS]
    assert topology == ['b' * 40]
    for cloud, message in [(Cloud(manifest, python=('get_event', TRIGGERS[0])), 'no trigger exists yet'),
                           (Cloud(manifest, python=('get_event', 'unknown')), 'staging inventory'),
                           (Cloud(manifest, python=()), 'staging inventory'),
                           (Cloud(manifest, eventarc=[{'name': 'leftover'}]), 'no Eventarc trigger')]:
        with pytest.raises(ValueError, match=message):
            activate.read_checks(manifest, cloud, stamps=False)
    monkeypatch.setattr(activate.release, 'plan_release', lambda manifest, live: {'backend': True, 'site': False})
    with pytest.raises(ValueError, match='live staging backend identity'):
        activate.read_checks(manifest, Cloud(manifest), stamps=False)


def test_dry_run_requires_the_cli_and_the_policy_to_agree_and_changes_nothing(offline, monkeypatch):
    manifest = manifest_for()
    cloud = Cloud(manifest)
    report = '\n'.join([*(f"RELEASE_MISSING_BINDING={row['role']} {row['member']}" for row in EXPECTED_BINDINGS(manifest)),
        *(f"RELEASE_PLANNED_IDENTITY={row['service']} {row['email']}" for row in SERVICE_IDENTITIES)])
    targets = []
    monkeypatch.setattr(activate, 'firebase', lambda m, env, target: targets.append(target) or (
        'Dry run complete!\n' + report if target == 'plan' else ''))
    assert activate.dry_run(manifest, environment(), cloud)['project_bindings'] == EXPECTED_BINDINGS(manifest)
    assert targets == ['validate', 'plan'] and cloud.writes == []
    for different in [report.rsplit('\n', 1)[0], report + '\n' + report.split('\n')[0], '']:
        monkeypatch.setattr(activate, 'firebase', lambda m, env, target, out=different: out)
        with pytest.raises(ValueError, match='agree'):
            activate.dry_run(manifest, environment(), cloud)


def run_apply(tmp_path, monkeypatch, cloud, manifest, *, fail_on=None, env=None):
    order = []
    def firebase(m, e, target):
        order.append(('firebase', target))
        if target == fail_on:
            raise ValueError('TOKEN-SENTINEL')
        if target.startswith('identity-'):
            assert cloud.writes == [], 'Identity initialization must precede all IAM grants'
            row = next(row for row in SERVICE_IDENTITIES if target == 'identity-' + row['service'].split('.')[0])
            return f"RELEASE_ENSURED_IDENTITY={row['service']} {row['email']}\n"
        cloud.python += TRIGGERS
        return ''
    monkeypatch.setattr(activate, 'firebase', firebase)
    monkeypatch.setattr(activate.bootstrap, 'operator_cloud', lambda env: cloud)
    verified = []
    monkeypatch.setattr(activate, 'verify_created', lambda m, c: verified.append(True))
    env = env or {**environment(), 'TRIGGERS_APPROVED': 'true'}
    try:
        activate.apply(manifest, env)
        error = None
    except ValueError as raised:
        error = raised
    return order, verified, error, json.loads((tmp_path / '.local/release' / activate.RESULT).read_text())


def test_apply_grants_only_the_planned_bindings_creates_then_lets_each_trigger_be_invoked(offline, monkeypatch):
    tmp_path, _ = offline
    manifest = manifest_for()
    cloud = Cloud(manifest)
    plan = activate.read_checks(manifest, cloud, stamps=False)
    (tmp_path / '.local/release' / activate.PLAN).write_text(json.dumps(plan))
    order, verified, error, record = run_apply(tmp_path, monkeypatch, cloud, manifest)
    assert error is None and verified == [True] and order == [('firebase', 'identity-pubsub'), ('firebase', 'identity-eventarc'), ('firebase', 'create')]
    project = [w for w in cloud.writes if w[:2] == ('projects', 'add-iam-policy-binding')]
    service = [w for w in cloud.writes if w[:3] == ('run', 'services', 'add-iam-policy-binding')]
    assert len(cloud.writes) == len(project) + len(service) == 3 + 8
    assert cloud.writes[:3] == project  # project bindings come first, before the creation
    for write, binding in zip(project, EXPECTED_BINDINGS(manifest)):
        assert write == ('projects', 'add-iam-policy-binding', manifest['project'], '--member', binding['member'],
            '--role', binding['role'], '--condition=None', '--format=none')
    runtime = 'serviceAccount:' + manifest['identities']['RUNTIME_SERVICE_ACCOUNT']
    assert [w[3] for w in service] == [name.replace('_', '-') for name in TRIGGERS]
    assert all(w[4:] == ('--region', 'us-central1', '--member', runtime, '--role', 'roles/run.invoker', '--format=none')
        for w in service)
    assert record['status'] == 'created-merge-the-pipeline-pr-now'
    assert record['service_identities_ensured'] == SERVICE_IDENTITIES
    assert record['identity_rollback'] == plan['identity_rollback']
    assert record['project_bindings_added'] == EXPECTED_BINDINGS(manifest) and len(record['service_bindings_added']) == 8


def test_apply_needs_its_own_approval_and_the_unchanged_dry_run_plan(offline, monkeypatch):
    tmp_path, _ = offline
    manifest = manifest_for()
    monkeypatch.setattr(activate.bootstrap, 'operator_cloud', lambda env: pytest.fail('must not authenticate'))
    for approvals in [{}, {'TRIGGERS_APPROVED': 'yes'}, {'MIGRATION_APPROVED': 'true', 'BOOTSTRAP_CLOUD_APPROVED': 'true'}]:
        with pytest.raises(ValueError, match='explicit trigger creation approval'):
            activate.apply(manifest, {**environment(), **approvals})
    cloud = Cloud(manifest)
    plan = activate.read_checks(manifest, cloud, stamps=False)
    (tmp_path / '.local/release' / activate.PLAN).write_text(json.dumps({**plan, 'project_bindings': []}))
    monkeypatch.setattr(activate.bootstrap, 'operator_cloud', lambda env: cloud)
    with pytest.raises(ValueError, match='unchanged approved dry-run plan'):
        activate.apply(manifest, {**environment(), 'TRIGGERS_APPROVED': 'true'})
    assert cloud.writes == []


def test_failed_creation_stops_without_retry_rollback_or_leaking_diagnostics(offline, monkeypatch):
    tmp_path, _ = offline
    manifest = manifest_for()
    cloud = Cloud(manifest)
    (tmp_path / '.local/release' / activate.PLAN).write_text(json.dumps(activate.read_checks(manifest, cloud, stamps=False)))
    order, verified, error, record = run_apply(tmp_path, monkeypatch, cloud, manifest, fail_on='create')
    assert 'SENTINEL' not in str(error) and 'remove' in str(error)
    assert order == [('firebase', 'identity-pubsub'), ('firebase', 'identity-eventarc'), ('firebase', 'create')] and verified == []
    assert all(w[:2] == ('projects', 'add-iam-policy-binding') for w in cloud.writes) and len(cloud.writes) == 3
    assert record['status'] == 'incomplete-run-remove-dry-run-first'
    assert record['project_bindings_added'] == EXPECTED_BINDINGS(manifest) and record['service_bindings_added'] == []


@pytest.mark.parametrize('runtime_exists', [False, True])
def test_apply_preserves_roles_automatically_granted_during_identity_initialization(offline, monkeypatch, runtime_exists):
    tmp_path, _ = offline
    manifest = manifest_for()
    cloud = Cloud(manifest)
    if runtime_exists:
        binding = EXPECTED_BINDINGS(manifest)[2]
        cloud.policy['bindings'].append(dict(role=binding['role'], members=[binding['member']]))
    sleeps = []
    monkeypatch.setattr(activate.time, 'sleep', sleeps.append)
    plan = activate.read_checks(manifest, cloud, stamps=False)
    (tmp_path / '.local/release' / activate.PLAN).write_text(json.dumps(plan))
    def firebase(m, env, target):
        if target.startswith('identity-'):
            row = next(row for row in SERVICE_IDENTITIES if target == 'identity-' + row['service'].split('.')[0])
            cloud.policy['bindings'].append(dict(role='roles/' + row['service'].split('.')[0] + '.serviceAgent',
                members=['serviceAccount:' + row['email']]))
            return f"RELEASE_ENSURED_IDENTITY={row['service']} {row['email']}\n"
        cloud.python += TRIGGERS
        return ''
    monkeypatch.setattr(activate, 'firebase', firebase)
    monkeypatch.setattr(activate.bootstrap, 'operator_cloud', lambda env: cloud)
    monkeypatch.setattr(activate, 'verify_created', lambda *args: None)
    activate.apply(manifest, {**environment(), 'TRIGGERS_APPROVED': 'true'})
    record = json.loads((tmp_path / '.local/release' / activate.RESULT).read_text())
    assert record['project_bindings_added'] == ([] if runtime_exists else EXPECTED_BINDINGS(manifest)[2:])
    assert record['service_identities_ensured'] == SERVICE_IDENTITIES
    assert sleeps == [120], 'Automatically granted roles also need IAM propagation before creation'
    assert len([w for w in cloud.writes if w[:2] == ('projects', 'add-iam-policy-binding')]) == int(not runtime_exists)


def test_post_initialization_policy_change_cannot_expand_the_approved_binding_plan(offline, monkeypatch):
    tmp_path, _ = offline
    manifest = manifest_for()
    cloud = Cloud(manifest)
    runtime = EXPECTED_BINDINGS(manifest)[2]
    cloud.policy['bindings'].append(dict(role=runtime['role'], members=[runtime['member']]))
    (tmp_path / '.local/release' / activate.PLAN).write_text(json.dumps(activate.read_checks(manifest, cloud, stamps=False)))
    def firebase(m, env, target):
        assert target.startswith('identity-'), 'Policy drift must stop before creating triggers'
        row = next(row for row in SERVICE_IDENTITIES if target == 'identity-' + row['service'].split('.')[0])
        if target == 'identity-eventarc':
            cloud.policy['bindings'] = [binding for binding in cloud.policy['bindings'] if binding['role'] != runtime['role']]
        return f"RELEASE_ENSURED_IDENTITY={row['service']} {row['email']}\n"
    monkeypatch.setattr(activate, 'firebase', firebase)
    monkeypatch.setattr(activate.bootstrap, 'operator_cloud', lambda env: cloud)
    with pytest.raises(ValueError, match='no automatic rollback'):
        activate.apply(manifest, {**environment(), 'TRIGGERS_APPROVED': 'true'})
    assert cloud.writes == []
    record = json.loads((tmp_path / '.local/release' / activate.RESULT).read_text())
    assert record['service_identities_ensured'] == SERVICE_IDENTITIES
    assert record['project_bindings_added'] == []


def test_identity_failure_records_partial_ensure_and_stops_before_any_bindings(offline, monkeypatch):
    tmp_path, _ = offline
    manifest = manifest_for()
    cloud = Cloud(manifest)
    (tmp_path / '.local/release' / activate.PLAN).write_text(json.dumps(activate.read_checks(manifest, cloud, stamps=False)))
    order, verified, error, record = run_apply(tmp_path, monkeypatch, cloud, manifest, fail_on='identity-eventarc')
    assert error is not None and 'SENTINEL' not in str(error)
    assert order == [('firebase', 'identity-pubsub'), ('firebase', 'identity-eventarc')]
    assert cloud.writes == [] and verified == []
    assert record['service_identities_ensured'] == SERVICE_IDENTITIES[:1]
    assert record['service_identities_attempted'] == SERVICE_IDENTITIES
    assert record['status'] == 'incomplete-run-remove-dry-run-first'


def test_created_triggers_must_use_the_runtime_account_and_be_invocable(monkeypatch):
    manifest = manifest_for()
    rows = function_rows(manifest, ['get_event'] + TRIGGERS)
    monkeypatch.setattr(activate.bootstrap, 'verify_deployed', lambda *a, **k: None)
    monkeypatch.setattr(activate.release, 'verify_trigger_invokers', lambda m, cloud: 8)
    activate.verify_created(manifest, lambda m, *a: json.dumps(rows))
    for bad in [function_rows(manifest, ['get_event'] + TRIGGERS, trigger_account='other@x.iam.gserviceaccount.com'),
                function_rows(manifest, ['get_event'] + TRIGGERS[:-1])]:
        with pytest.raises(ValueError):
            activate.verify_created(manifest, lambda m, *a, rows=bad: json.dumps(rows))
    monkeypatch.setattr(activate.release, 'verify_trigger_invokers', lambda m, cloud: 7)
    with pytest.raises(ValueError, match='invoke'):
        activate.verify_created(manifest, lambda m, *a: json.dumps(rows))


def test_remove_is_a_dry_run_by_default_and_removes_only_triggers_and_recorded_bindings(offline, monkeypatch, capsys):
    tmp_path, _ = offline
    manifest = manifest_for()
    cloud = Cloud(manifest, python=['get_event'] + TRIGGERS[:3])  # a partial creation
    monkeypatch.setattr(activate.bootstrap, 'operator_cloud', lambda env: cloud)
    recorded = EXPECTED_BINDINGS(manifest)[2:]
    (tmp_path / '.local/release' / activate.RESULT).write_text(json.dumps(dict(project=manifest['project'],
        status='incomplete-run-remove-dry-run-first', project_bindings_added=recorded, service_bindings_added=[])))
    activate.remove(manifest, environment(), execute=False)
    printed = json.loads(capsys.readouterr().out.split('\nDry run')[0])
    assert printed['triggers_present'] == TRIGGERS[:3] and cloud.writes == []
    assert printed['commands'][0] == f'gcloud functions delete {TRIGGERS[0]} --region us-central1 --project {manifest["project"]} --quiet'
    with pytest.raises(ValueError, match='removal approval'):
        activate.remove(manifest, {**environment(), 'TRIGGERS_APPROVED': 'true'}, execute=True)
    activate.remove(manifest, {**environment(), 'TRIGGERS_REMOVAL_APPROVED': 'true'}, execute=True)
    assert [w[:3] for w in cloud.writes] == [('functions', 'delete', name) for name in TRIGGERS[:3]] + [
        ('projects', 'remove-iam-policy-binding', manifest['project'])]
    assert cloud.writes[-1][3:7] == ('--member', recorded[0]['member'], '--role', recorded[0]['role'])
    assert cloud.python == ['get_event']
    assert json.loads((tmp_path / '.local/release' / activate.RESULT).read_text())['status'] == 'removed'


def test_remove_never_touches_functions_outside_the_approved_triggers(offline, monkeypatch):
    manifest = manifest_for()
    cloud = Cloud(manifest, python=['get_event', TRIGGERS[0], 'unknown'])
    monkeypatch.setattr(activate.bootstrap, 'operator_cloud', lambda env: cloud)
    with pytest.raises(ValueError, match='staging inventory'):
        activate.remove(manifest, {**environment(), 'TRIGGERS_REMOVAL_APPROVED': 'true'}, execute=True)
    assert cloud.writes == []


def test_node_adapter_requires_approval_clean_pushed_source_and_the_code_triggers():
    manifest = manifest_for()
    env = {'BOOTSTRAP_APPROVED_SHA': manifest['sha'], 'BOOTSTRAP_OPERATOR_EMAIL': manifest['bootstrap']['operator']}
    source = {'sha': manifest['sha'], 'clean': True, 'pushed': True}
    script = ("const {validateActivation,deployArguments}=require('./scripts/deployment/firebase-triggers.cjs');"
        "const [m,e,s,op]=JSON.parse(require('fs').readFileSync(0,'utf8'));"
        "try{const t=validateActivation(m,e,s,op);console.log(JSON.stringify({t,args:deployArguments(m,'/r','sel',op)}))}"
        "catch(error){console.log(JSON.stringify({error:error.message}))}")

    def run(m, e, s, op):
        result = subprocess.run(['node', '-e', script], cwd=ROOT, input=json.dumps([m, e, s, op]), capture_output=True, text=True)
        assert result.returncode == 0, result.stderr
        return json.loads(result.stdout)
    planned = run(manifest, env, source, 'plan')
    assert planned['t'] == sorted(TRIGGERS) and planned['args'][-1] == '--dry-run'
    assert run(manifest, {**env, 'TRIGGERS_APPROVED': 'true'}, source, 'create')['args'][-1] == 'sel'
    for m, e, s, op in [(manifest, env, source, 'create'),                                     # no approval
                        (manifest, {**env, 'CI': 'true'}, source, 'plan'),
                        (manifest, env, {**source, 'pushed': False}, 'plan'),
                        (manifest, env, {**source, 'clean': False}, 'plan'),
                        (manifest, env, {**source, 'sha': 'c' * 40}, 'plan'),
                        ({**manifest, 'triggers': TRIGGERS[:-1]}, env, source, 'plan'),
                        ({**manifest, 'environment': 'production'}, env, source, 'plan')]:
        assert 'error' in run(m, e, s, op)
