#!/usr/bin/env python3
"""One-time creation of the 8 staging Firestore triggers, explicitly operated by the owner. Dry run by default.

`create` (dry run): read-only checks, the guarded Firebase CLI dry run and the exact list of cloud changes, saved as the
plan. `create --apply` (TRIGGERS_APPROVED=true): initializes only the Pub/Sub and Eventarc Google-owned service
identities, grants only still-missing targeted project bindings (service agents and event receiving for the runtime
account), creates only the 8 triggers from the checked-out commit, lets the runtime
account invoke each of their 8 services, then verifies. `remove` (dry run) / `remove --apply`
(TRIGGERS_REMOVAL_APPROVED=true): deletes the triggers and only the bindings this tool recorded as added.
Google-owned identities persist after removal. Never touches HTTP functions, the site, scheduled jobs, secrets or
data, and is not a rollback baseline.
"""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time

import bootstrap_staging as bootstrap
import migrate_staging
import release

ROOT = release.ROOT
require = release.require
PROJECT_NUMBER = '1005755179074'
TRIGGERS = ('on_entrance_scan_written', 'on_membership_created', 'on_membership_written', 'on_participant_created',
    'on_participant_written', 'on_purchase_written', 'process_analytics_rebuild_job', 'process_send_location_job')
INVOKER_ROLE = 'roles/run.invoker'
# The only project bindings this tool may add. Firebase CLI would instead propose project-wide grants to default
# accounts (run.invoker and eventarc.eventReceiver to the Compute default account, token creator to Pub/Sub): refused.
GRANTABLE_ROLES = {'roles/eventarc.serviceAgent', 'roles/pubsub.serviceAgent', 'roles/eventarc.eventReceiver'}
# Project IAM changes can take minutes to reach Eventarc; creating a trigger before that fails.
IAM_PROPAGATION_SECONDS = 120
GITHUB_VARIABLES = ['DEPLOY_SERVICE_ACCOUNT', 'BUILD_SERVICE_ACCOUNT', 'RUNTIME_SERVICE_ACCOUNT',
    'WEB_RUNTIME_SERVICE_ACCOUNT', 'WIF_PROVIDER', 'PAYPAL_CLIENT_ID', 'MAILERSEND_FROM_EMAIL', 'MAILERSEND_FROM_NAME',
    'MAIL_ALLOWED_RECIPIENTS', 'SOUNDCLOUD_CLIENT_ID', 'FIREBASE_API_KEY', 'FIREBASE_APP_ID',
    'CONTACT_MESSAGES_TO_EMAIL', 'MAILERSEND_LOGO_URL']
PLAN = 'staging-triggers-plan.json'
RESULT = 'staging-triggers-result.json'
SERVICE_IDENTITIES = [dict(service=service + '.googleapis.com',
    email=f'service-{PROJECT_NUMBER}@gcp-sa-{service}.iam.gserviceaccount.com') for service in ['pubsub', 'eventarc']]
IDENTITY_ROLLBACK = 'Google-owned service identities persist; removal does not delete them.'


def short_name(row):
    return row['name'].rsplit('/', 1)[-1]


def codebase(row):
    return row.get('labels', {}).get('firebase-functions-codebase')


def service_name(function_id):
    return function_id.lower().replace('_', '-')


def prepare(env, endpoints):
    manifest = bootstrap.prepare(env, endpoints)
    events = sorted(row['id'] for row in endpoints if row['kind'] == 'event')
    require(events == sorted(TRIGGERS), 'the code has exactly the 8 approved Firestore triggers')
    manifest['triggers'] = list(TRIGGERS)
    return manifest


def validate_source(env, *, sha, clean, pushed, origin):
    """The approved commit (the pipeline PR head, or main after it): clean, pushed, this repository."""
    require(re.fullmatch(release.SHA, env.get('BOOTSTRAP_APPROVED_SHA', '')) and sha == env['BOOTSTRAP_APPROVED_SHA'] and
        clean and pushed, 'approved clean pushed checkout')
    require(origin in {'git@github.com:Vittorix99/mcp-website.git', 'https://github.com/Vittorix99/mcp-website.git',
        'https://github.com/Vittorix99/mcp-website'}, 'repository origin')


def source_check(env):
    command = release.command
    sha = command(['git', 'rev-parse', 'HEAD']).strip()
    validate_source(env, sha=sha, clean=not command(['git', 'status', '--porcelain', '--untracked-files=normal']).strip(),
        pushed=bool(command(['git', 'branch', '-r', '--contains', sha]).strip()),
        origin=command(['git', 'remote', 'get-url', 'origin']).strip())


def required_bindings(manifest):
    """Same list as `requiredProjectBindings` in cli-guards.cjs for event functions: (accepted roles, member)."""
    agent = lambda name: f'serviceAccount:service-{PROJECT_NUMBER}@{name}.iam.gserviceaccount.com'
    return [(('roles/cloudfunctions.standardServiceAgent', 'roles/cloudfunctions.serviceAgent'), agent('gcf-admin-robot')),
            (('roles/cloudbuild.serviceAgent',), agent('gcp-sa-cloudbuild')),
            (('roles/eventarc.serviceAgent',), agent('gcp-sa-eventarc')),
            (('roles/pubsub.serviceAgent',), agent('gcp-sa-pubsub')),
            (('roles/eventarc.eventReceiver',), 'serviceAccount:' + manifest['identities']['RUNTIME_SERVICE_ACCOUNT'])]


def missing_bindings(policy, required):
    """Unconditional bindings that are absent, as {role, member}; never a project-wide grant to a default account."""
    missing = []
    for roles, member in required:
        if not any(binding.get('role') in roles and not binding.get('condition') and member in binding.get('members', [])
                   for binding in policy.get('bindings', [])):
            missing.append(dict(role=roles[0], member=member))
    for binding in missing:
        require(binding['role'] in GRANTABLE_ROLES, 'Functions and Cloud Build service agents already provisioned')
    return missing


def validate_inventory(manifest, rows, *, triggers=()):
    """Exactly the HTTP functions, the given triggers and one SSR site; nothing else in the project."""
    http = {row['id'] for row in manifest['bootstrap']['endpoints'] if row['kind'] == 'http'}
    python = {short_name(row) for row in rows if codebase(row) == 'python_codebase'}
    site = [row for row in rows if codebase(row) == 'firebase-frameworks-' + manifest['project']]
    require(python == http | set(triggers) and len(site) == 1 and len(rows) == len(python) + len(site),
        'staging inventory is the HTTP functions, the expected triggers and one SSR site')


def read_checks(manifest, cloud, *, stamps):
    """Everything verifiable before the first write; returns the plan. Read-only."""
    release.cloud_preflight(manifest, cloud=cloud)
    rows = json.loads(cloud(manifest, 'functions', 'list', '--regions=-', '--format=json(name,labels)'))
    present = sorted(set(TRIGGERS) & {short_name(row) for row in rows if codebase(row) == 'python_codebase'})
    require(not present, 'no trigger exists yet; a partial creation is removed first with `remove`')
    validate_inventory(manifest, rows)
    require(json.loads(cloud(manifest, 'eventarc', 'triggers', 'list', '--location=-', '--format=json(name)')) == [],
        'no Eventarc trigger exists yet')
    repository = json.loads(cloud(manifest, 'artifacts', 'repositories', 'describe', 'gcf-artifacts',
        '--location', release.REGION, '--format=json(name,labels,cleanupPolicies,cleanupPolicyDryRun)'))
    migrate_staging.validate_migration_retention(repository,
        'projects/' + manifest['project'] + '/locations/' + release.REGION + '/repositories/gcf-artifacts')
    # The triggers carry this commit's backend identity: it must be the live one, or the next release stops.
    live = release.read_live(manifest)
    require(not release.plan_release(manifest, live)['backend'], 'live staging backend identity equals this commit')
    release.verify_topology(live['site'].get('release_sha'))
    if stamps:
        release.verify_function_releases(manifest, cloud=cloud)
    policy = json.loads(cloud(manifest, 'projects', 'get-iam-policy', manifest['project'], '--format=json(bindings)'))
    member = 'serviceAccount:' + manifest['identities']['RUNTIME_SERVICE_ACCOUNT']
    return dict(schema=1, project=manifest['project'], sha=manifest['sha'], backend=manifest['components']['backend'],
        create=list(TRIGGERS), service_identities=SERVICE_IDENTITIES, identity_rollback=IDENTITY_ROLLBACK,
        project_bindings=missing_bindings(policy, required_bindings(manifest)),
        service_bindings=[dict(service=service_name(name), role=INVOKER_ROLE, member=member) for name in TRIGGERS])


def operator_base(manifest, env, credential):
    scratch = ROOT / '.local/release'
    base = bootstrap.operator_environment(env)
    base.update({key: env[key] for key in ['BOOTSTRAP_OPERATOR_EMAIL', 'BOOTSTRAP_APPROVED_SHA', 'TRIGGERS_APPROVED']
        if env.get(key)})
    base.update(BOOTSTRAP_OPERATOR_ADC=credential, GOOGLE_APPLICATION_CREDENTIALS=credential,
        MCP_RELEASE_CONFIG=str(scratch / 'config.json'), GCLOUD_PROJECT=manifest['project'],
        GOOGLE_CLOUD_PROJECT=manifest['project'], NEXT_TELEMETRY_DISABLED='1', FIREBASE_CLI_DISABLE_UPDATE_CHECK='1')
    return base


def firebase(manifest, env, target):
    """Guarded CLI run with generated configuration; the generated dotenv files (public values) never outlive it."""
    credential = env.get('BOOTSTRAP_OPERATOR_ADC', '')
    require(Path(credential).is_absolute(), 'explicit private operator ADC path')
    scratch = ROOT / '.local/release'
    release.write_configuration(manifest)
    try:
        with tempfile.TemporaryDirectory(prefix='operator-', dir=scratch) as profile:
            return release.command(['node', str(ROOT / 'scripts/deployment/firebase-triggers.cjs'), target],
                env={**operator_base(manifest, env, credential), 'XDG_CONFIG_HOME': profile})
    finally:
        for directory in [ROOT / 'mcp-backend/functions', ROOT / 'mcp-website']:
            (directory / ('.env.' + manifest['project'])).unlink(missing_ok=True)


def reported_bindings(output):
    """Missing bindings the CLI guard printed during its dry run, in the guard's order."""
    rows = re.findall(r'^RELEASE_MISSING_BINDING=(roles/[A-Za-z.]+) (serviceAccount:[a-z0-9@.-]+)$', output, re.M)
    return [dict(role=role, member=member) for role, member in rows]


def reported_identities(output, prefix):
    rows = re.findall(r'^RELEASE_' + prefix + r'_IDENTITY=([a-z]+\.googleapis\.com) (service-[0-9]+@gcp-sa-[a-z]+\.iam\.gserviceaccount\.com)$', output, re.M)
    return [dict(service=service, email=email) for service, email in rows]


def dry_run(manifest, env, cloud):
    plan = read_checks(manifest, cloud, stamps=True)
    firebase(manifest, env, 'validate')
    # Two independent readings must agree: the project policy here, the CLI guard during its own dry run.
    output = firebase(manifest, env, 'plan')
    require(reported_identities(output, 'PLANNED') == plan['service_identities'],
        'CLI dry run and plan agree on the proposed identity initializations')
    require(reported_bindings(output) == plan['project_bindings'],
        'CLI dry run and project policy agree on the missing bindings')
    return plan


def verify_created(manifest, cloud):
    rows = json.loads(cloud(manifest, 'functions', 'list', '--regions=-',
        '--format=json(name,labels,eventTrigger.serviceAccountEmail,serviceConfig.service)'))
    validate_inventory(manifest, rows, triggers=TRIGGERS)
    runtime = manifest['identities']['RUNTIME_SERVICE_ACCOUNT']
    for row in rows:
        if short_name(row) in TRIGGERS:
            require(row.get('eventTrigger', {}).get('serviceAccountEmail') == runtime, 'trigger account is the runtime account')
    bootstrap.verify_deployed(manifest, cloud, web=1, kinds=('http', 'event'))
    require(release.verify_trigger_invokers(manifest, cloud=cloud) == len(TRIGGERS), 'every trigger may invoke its service')


def trigger_services(manifest, cloud):
    rows = json.loads(cloud(manifest, 'functions', 'list', '--regions=-', '--format=json(name,labels,serviceConfig.service)'))
    services = {short_name(row): row.get('serviceConfig', {}).get('service', '').rsplit('/', 1)[-1]
        for row in rows if codebase(row) == 'python_codebase' and short_name(row) in TRIGGERS}
    require(services == {name: service_name(name) for name in TRIGGERS}, 'created trigger services')
    return services


def write_record(record):
    path = ROOT / '.local/release' / RESULT
    path.write_text(json.dumps(record, sort_keys=True) + '\n')
    path.chmod(0o600)


def apply(manifest, env):
    require(env.get('TRIGGERS_APPROVED') == 'true', 'explicit trigger creation approval')
    cloud = bootstrap.operator_cloud(env)
    plan = read_checks(manifest, cloud, stamps=False)
    require(json.loads((ROOT / '.local/release' / PLAN).read_text()) == plan, 'unchanged approved dry-run plan')
    record = dict(schema=1, project=manifest['project'], sha=manifest['sha'], status='started',
        project_bindings_added=[], service_bindings_added=[], service_identities_attempted=[],
        service_identities_ensured=[], identity_rollback=IDENTITY_ROLLBACK)
    write_record(record)
    try:
        for identity in plan['service_identities']:
            record['service_identities_attempted'].append(identity)
            write_record(record)
            output = firebase(manifest, env, 'identity-' + identity['service'].split('.')[0])
            require(reported_identities(output, 'ENSURED') == [identity], 'completed approved service identity initialization')
            record['service_identities_ensured'].append(identity)
            write_record(record)
        policy = json.loads(cloud(manifest, 'projects', 'get-iam-policy', manifest['project'], '--format=json(bindings)'))
        pending = missing_bindings(policy, required_bindings(manifest))
        require(all(binding in plan['project_bindings'] for binding in pending), 'post-initialization IAM stays within approved plan')
        for binding in pending:
            cloud(manifest, 'projects', 'add-iam-policy-binding', manifest['project'], '--member', binding['member'],
                '--role', binding['role'], '--condition=None', '--format=none')
            record['project_bindings_added'].append(binding)
            write_record(record)
        # Initialization may have supplied the planned service-agent roles automatically.
        if plan['project_bindings']:
            time.sleep(IAM_PROPAGATION_SECONDS)
        firebase(manifest, env, 'create')
        trigger_services(manifest, cloud)
        for binding in plan['service_bindings']:
            cloud(manifest, 'run', 'services', 'add-iam-policy-binding', binding['service'], '--region', release.REGION,
                '--member', binding['member'], '--role', binding['role'], '--format=none')
            record['service_bindings_added'].append(binding)
            write_record(record)
        verify_created(manifest, cloud)
    except BaseException as error:  # an interrupt also leaves a partial state to remove
        record['status'] = 'incomplete-run-remove-dry-run-first'
        write_record(record)
        if not isinstance(error, Exception):
            raise
        raise ValueError('Trigger creation stopped; no automatic rollback or retry: run `remove` (dry run first)') from None
    record['status'] = 'created-merge-the-pipeline-pr-now'
    write_record(record)


def removal_commands(manifest, rows, record):
    present = [name for name in TRIGGERS if name in {short_name(row) for row in rows if codebase(row) == 'python_codebase'}]
    project = ['--project', manifest['project'], '--quiet']
    deletes = [['functions', 'delete', name, '--region', release.REGION] for name in present]
    # Only what this tool recorded as added; service bindings disappear with their services.
    bindings = [['projects', 'remove-iam-policy-binding', manifest['project'], '--member', row['member'],
        '--role', row['role'], '--condition=None', '--format=none'] for row in (record or {}).get('project_bindings_added', [])]
    return present, deletes, bindings, [' '.join(['gcloud', *args, *project]) for args in deletes + bindings]


def remove(manifest, env, *, execute):
    cloud = bootstrap.operator_cloud(env)
    rows = json.loads(cloud(manifest, 'functions', 'list', '--regions=-', '--format=json(name,labels)'))
    path = ROOT / '.local/release' / RESULT
    record = json.loads(path.read_text()) if path.exists() else None
    require(record is None or record.get('project') == manifest['project'], 'trigger result belongs to staging')
    present, deletes, bindings, printable = removal_commands(manifest, rows, record)
    validate_inventory(manifest, rows, triggers=present)
    print(json.dumps(dict(triggers_present=present, record_found=record is not None, commands=printable), indent=2))
    if not execute:
        print('Dry run: nothing changed. Without a result record no project binding is removed.')
        return
    require(env.get('TRIGGERS_REMOVAL_APPROVED') == 'true', 'explicit trigger removal approval')
    for args in deletes + bindings:
        cloud(manifest, *args)
    after = json.loads(cloud(manifest, 'functions', 'list', '--regions=-', '--format=json(name,labels)'))
    validate_inventory(manifest, after)
    if record is not None:
        record['status'] = 'removed'
        write_record(record)
    print('Triggers removed; HTTP functions and site untouched. Revert the pipeline PR if it was merged.')


def with_github_variables(env):
    rows = json.loads(release.command(['gh', 'variable', 'list', '--env', 'staging', '--repo', release.REPOSITORY,
        '--json', 'name,value']))
    return {**env, **{row['name']: row['value'] for row in rows if row['name'] in GITHUB_VARIABLES}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('operation', choices=['create', 'remove'])
    parser.add_argument('--apply', action='store_true', help='execute the cloud changes; without it, dry run only')
    parser.add_argument('--from-github-variables', action='store_true',
        help='read the public staging Environment variables with gh instead of the shell environment')
    args = parser.parse_args()
    env = with_github_variables(os.environ) if args.from_github_variables else dict(os.environ)
    manifest = prepare(env, bootstrap.discover_endpoints())
    if args.operation == 'remove':
        remove(manifest, env, execute=args.apply)
        return
    source_check(env)
    # The real pinned CLI selector must pick exactly the 8 triggers (no prefix collision), offline.
    result = subprocess.run(['node', str(ROOT / 'scripts/deployment/firebase-triggers.cjs'), 'selectors'],
        cwd=ROOT, env=bootstrap.operator_environment(os.environ),
        input=json.dumps(manifest['bootstrap']['endpoints']), text=True, capture_output=True)
    require(result.returncode == 0 and result.stdout.strip() == ','.join(
        'functions:python_codebase:' + name for name in sorted(TRIGGERS)), 'exact pinned CLI trigger selector')
    scratch = ROOT / '.local/release'
    scratch.mkdir(parents=True, exist_ok=True, mode=0o700)
    if not args.apply:
        plan = dry_run(manifest, env, bootstrap.operator_cloud(env))
        (scratch / PLAN).write_text(json.dumps(plan, sort_keys=True) + '\n')
        print(json.dumps(plan, indent=2, sort_keys=True))
        print('Dry run: nothing changed. These are the only cloud changes `create --apply` makes.')
        return
    apply(manifest, env)
    print('8 triggers created and verified. Merge the pipeline PR now; no other release before it.')


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print('Guarded staging trigger activation failed: ' + (str(error) if isinstance(error, ValueError) else type(error).__name__),
            file=sys.stderr)
        sys.exit(1)
