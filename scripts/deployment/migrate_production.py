#!/usr/bin/env python3
"""One-time production migration onto the release pipeline, explicitly operated by the owner.

Updates the existing production Python functions (HTTP, scheduled and event-triggered) and the SSR site in place,
and creates only the approved new functions, with personal operator credentials: a documented exception to the
OIDC release. It never deletes, never touches the legacy `app` function, and is not a rollback baseline.
"""
import argparse
import json
import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import re
import subprocess
import sys
import tempfile

import bootstrap_staging as bootstrap
import migrate_staging as staging
import release

ROOT = release.ROOT
require = release.require
PRODUCTION_PROJECT_NUMBER = '407185703168'
# Functions that exist in the code but not yet in production. `deployment_health` is what lets the pipeline read the
# live release identity; the others of this list are created once, here, because the OIDC release cannot create
# public services.
NEW_FUNCTIONS = ['deployment_health', 'recover_order_event']
# Tolerated but not required: `app` was the first site server, with no Cloud Run service behind it.
LEGACY_FUNCTIONS = {'app'}
GITHUB_VARIABLES = ['DEPLOY_SERVICE_ACCOUNT', 'BUILD_SERVICE_ACCOUNT', 'RUNTIME_SERVICE_ACCOUNT',
    'WEB_RUNTIME_SERVICE_ACCOUNT', 'WIF_PROVIDER', 'PAYPAL_CLIENT_ID', 'MAILERSEND_FROM_EMAIL',
    'MAILERSEND_FROM_NAME', 'SOUNDCLOUD_CLIENT_ID', 'FIREBASE_API_KEY', 'FIREBASE_APP_ID',
    'CONTACT_MESSAGES_TO_EMAIL', 'MAILERSEND_LOGO_URL']


def codebase(row):
    return row.get('labels', {}).get('firebase-functions-codebase')


def short_name(row):
    return row['name'].rsplit('/', 1)[-1]


def service_name(function_id):
    return function_id.lower().replace('_', '-')


def prepare(env, endpoints, *, create=None):
    # `create` is the list of functions that do not exist yet: all of NEW_FUNCTIONS on the first run, none (update-only)
    # once they exist. It can never name anything outside NEW_FUNCTIONS.
    create = list(NEW_FUNCTIONS if create is None else create)
    require(set(create) <= set(NEW_FUNCTIONS) and len(set(create)) == len(create), 'creatable functions are a subset of the approved new ones')
    require(not any(env.get(key) for key in ['CI', 'GITHUB_ACTIONS', 'FIREBASE_TOKEN',
        'GOOGLE_APPLICATION_CREDENTIALS']), 'local explicit operator authentication')
    operator = env.get('BOOTSTRAP_OPERATOR_EMAIL', '')
    require(re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', operator), 'named bootstrap operator')
    manifest = release.public_configuration('production', env, env.get('BOOTSTRAP_APPROVED_SHA', ''))
    require(manifest['wif_provider'].split('/')[1] == PRODUCTION_PROJECT_NUMBER, 'production project number')
    require(endpoints and all(set(row) == {'id', 'kind'} and re.fullmatch(r'[a-z][a-z0-9_-]{0,62}', row['id']) and
        row['kind'] in {'http', 'event', 'schedule'} for row in endpoints) and
        len({row['id'] for row in endpoints}) == len(endpoints), 'SDK endpoint inventory')
    kinds = {row['id']: row['kind'] for row in endpoints}
    require(all(kinds.get(name) == 'http' for name in NEW_FUNCTIONS), 'approved new functions are HTTP endpoints of the code')
    manifest['bootstrap'] = dict(operator=operator, endpoints=endpoints, create=create)
    return manifest


def validate_existing_inventory(manifest, functions, hosting):
    """Production must be exactly: every approved function except the new ones and the SSR site; `app` may be there."""
    endpoints = manifest['bootstrap']['endpoints']
    create = set(manifest['bootstrap']['create'])
    expected = {row['id'] for row in endpoints} - create
    python = {short_name(row) for row in functions if codebase(row) == 'python_codebase'}
    site = [row for row in functions if codebase(row) == 'firebase-frameworks-' + manifest['project']]
    legacy = {short_name(row) for row in functions if codebase(row) == 'js_codebase'}
    require(python == expected, 'existing production inventory matches the approved update set')
    require(len(site) == 1 and legacy <= LEGACY_FUNCTIONS and
        len(functions) == len(python) + len(site) + len(legacy), 'only the SSR site and the known legacy function besides the backend')
    require(isinstance(hosting, dict) and bool(hosting.get('releases')), 'existing Hosting release')


def expected_invoker(manifest, kind):
    if kind == 'http':
        return ['allUsers']
    return ['serviceAccount:' + manifest['identities']['RUNTIME_SERVICE_ACCOUNT']]


def invoker_mismatches(manifest, cloud):
    """Services whose Cloud Run invoker would make the CLI refuse mid-run. Read-only; event functions have none."""
    todo = [row for row in manifest['bootstrap']['endpoints']
            if row['kind'] in {'http', 'schedule'} and row['id'] not in manifest['bootstrap']['create']]

    def check(row):
        policy = json.loads(cloud(manifest, 'run', 'services', 'get-iam-policy', service_name(row['id']),
            '--region', release.REGION, '--format=json(bindings)') or '{}')
        rows = [binding for binding in policy.get('bindings', []) if binding.get('role') == 'roles/run.invoker']
        good = (len(rows) == 1 and not rows[0].get('condition') and
            sorted(rows[0].get('members', [])) == sorted(expected_invoker(manifest, row['kind'])))
        return None if good else row['id']
    with ThreadPoolExecutor(max_workers=8) as pool:
        return sorted(name for name in pool.map(check, todo) if name)


def verify_deployed(manifest, cloud, *, hosting=False, stamps=True):
    # The SSR site still runs under its legacy identity until the hosting phase has run.
    rows = json.loads(cloud(manifest, 'functions', 'list', '--regions=-',
        '--format=json(name,labels,buildConfig.serviceAccount,serviceConfig.serviceAccountEmail)'))
    python = [row for row in rows if codebase(row) == 'python_codebase']
    site = [row for row in rows if codebase(row) == 'firebase-frameworks-' + manifest['project']]
    legacy = [row for row in rows if codebase(row) == 'js_codebase']
    require({short_name(row) for row in python} == {row['id'] for row in manifest['bootstrap']['endpoints']},
        'exact backend inventory after migration')
    require(len(site) == 1 and {short_name(row) for row in legacy} <= LEGACY_FUNCTIONS and
        len(rows) == len(python) + len(site) + len(legacy), 'SSR and legacy inventory')
    build = 'projects/' + manifest['project'] + '/serviceAccounts/' + manifest['identities']['BUILD_SERVICE_ACCOUNT']
    for row in python + (site if hosting else []):
        require(row['name'].startswith('projects/' + manifest['project'] + '/locations/us-central1/functions/'),
            'deployed project and region')
        require(row.get('buildConfig', {}).get('serviceAccount') == build, 'deployed build identity')
        runtime = 'RUNTIME_SERVICE_ACCOUNT' if row in python else 'WEB_RUNTIME_SERVICE_ACCOUNT'
        require(row.get('serviceConfig', {}).get('serviceAccountEmail') == manifest['identities'][runtime],
            'deployed runtime identity')
    if stamps:
        release.verify_function_releases(manifest, cloud=cloud)
        release.verify_trigger_invokers(manifest, cloud=cloud)
    if hosting:
        release.smoke(manifest, site_sha=manifest['sha'])


def retention_allowed(repository, name):
    """Same rule as `migrationRetentionAllowed` in cli-guards.cjs: the opt-out label does not disable an existing
    DELETE policy, so a DELETE policy must be a dry run. Both layers must agree, or the CLI guard would stop the
    run in the middle of the deploy (firebase-tools checks the repository only after the updates)."""
    policies = list(repository.get('cleanupPolicies', {}).values())
    deletes = any(policy.get('action') == 'DELETE' for policy in policies)
    dry_run = repository.get('cleanupPolicyDryRun') is True
    opted_out = repository.get('labels', {}).get('firebase-functions-cleanup-opted-out') == 'true'
    require(repository.get('name') == name and not (deletes and not dry_run) and
        (opted_out or (bool(policies) and (dry_run or not deletes))),
        'artifact retention that cannot delete images during migration')


def read_checks(manifest, cloud, scratch):
    """Everything that can be verified before the first write. Returns nothing; raises on the first problem."""
    release.cloud_preflight(manifest, cloud=cloud)
    functions = json.loads(cloud(manifest, 'functions', 'list', '--regions=-', '--format=json(name,labels)'))
    validate_existing_inventory(manifest, functions, release.hosting(manifest, '/releases?pageSize=1', cloud=cloud))
    repository = json.loads(cloud(manifest, 'artifacts', 'repositories', 'describe', 'gcf-artifacts',
        '--location', release.REGION, '--format=json(name,labels,cleanupPolicies,cleanupPolicyDryRun)'))
    retention_allowed(repository,
        'projects/' + manifest['project'] + '/locations/' + release.REGION + '/repositories/gcf-artifacts')
    release.verify_trigger_invokers(manifest, cloud=cloud)
    bad = invoker_mismatches(manifest, cloud)
    require(not bad, 'service invokers match the approved configuration; owner provisioning needed for: ' + ', '.join(bad))
    # Public record of what serves traffic now (service and revision names only), the starting point for a manual restore.
    services = json.loads(cloud(manifest, 'run', 'services', 'list', '--platform=managed',
        '--format=json(metadata.name,status.traffic)'))
    scratch.mkdir(parents=True, exist_ok=True, mode=0o700)
    record = scratch / 'pre-migration-traffic.json'
    record.write_text(json.dumps(services, sort_keys=True) + '\n')
    record.chmod(0o600)


def apply(manifest, env):
    require(env.get('PRODUCTION_MIGRATION_APPROVED') == 'true', 'explicit production migration approval')
    clean_env = {key: value for key, value in env.items() if key != 'GOOGLE_APPLICATION_CREDENTIALS'}
    require(manifest == prepare(clean_env, bootstrap.discover_endpoints(), create=manifest['bootstrap']['create']), 'unchanged migration plan')
    bootstrap.source_check(env)
    credential = env.get('BOOTSTRAP_OPERATOR_ADC', '')
    require(Path(credential).is_absolute(), 'explicit private operator ADC path')
    cloud = bootstrap.operator_cloud(env)
    scratch = ROOT / '.local/release'
    read_checks(manifest, cloud, scratch)
    release.write_configuration(manifest)
    base = bootstrap.operator_environment(env)
    base.update({key: env[key] for key in ['BOOTSTRAP_OPERATOR_EMAIL', 'BOOTSTRAP_APPROVED_SHA',
        'PRODUCTION_MIGRATION_APPROVED']})
    base.update(BOOTSTRAP_OPERATOR_ADC=credential, GOOGLE_APPLICATION_CREDENTIALS=credential,
        MCP_RELEASE_CONFIG=str(scratch / 'config.json'), GCLOUD_PROJECT=manifest['project'],
        GOOGLE_CLOUD_PROJECT=manifest['project'], FIREBASE_CLI_EXPERIMENTS='webframeworks',
        NEXT_TELEMETRY_DISABLED='1', FIREBASE_CLI_DISABLE_UPDATE_CHECK='1')

    def firebase(target):
        # A different empty configstore per process prevents cached Firebase login overriding ADC.
        with tempfile.TemporaryDirectory(prefix='operator-', dir=scratch) as profile:
            release.command(['node', str(ROOT / 'scripts/deployment/firebase-migrate-production.cjs'), target],
                env={**base, 'XDG_CONFIG_HOME': profile})
    firebase('validate')
    result = dict(schema=1, project=manifest['project'], sha=manifest['sha'],
        components=manifest['components'], status='started')
    record = scratch / 'migration-production-result.json'
    record.write_text(json.dumps(result) + '\n')
    try:
        firebase('backend')
        verify_deployed(manifest, cloud)
        firebase('hosting')
        verify_deployed(manifest, cloud, hosting=True)
    except BaseException as error:  # an interrupt (Ctrl-C, closed terminal) also leaves production half-updated
        result['status'] = 'incomplete-owner-investigation-required'
        record.write_text(json.dumps(result) + '\n')
        if not isinstance(error, Exception):
            raise
        raise ValueError('Migration stopped; inspect public result and cloud inventory; no automatic rollback or retry') from None
    result['status'] = 'migrated-not-a-rollback-baseline'
    record.write_text(json.dumps(result) + '\n')


def with_github_variables(env):
    rows = json.loads(release.command(['gh', 'variable', 'list', '--env', 'production', '--repo', release.REPOSITORY,
        '--json', 'name,value']))
    return {**env, **{row['name']: row['value'] for row in rows if row['name'] in GITHUB_VARIABLES}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('operation', choices=['prepare', 'check', 'apply'])
    parser.add_argument('--update-only', action='store_true',
        help='re-baseline an already migrated production: update every function in place, create none')
    parser.add_argument('--from-github-variables', action='store_true',
        help='read the public production Environment variables with gh instead of the shell environment')
    args = parser.parse_args()
    env = with_github_variables(os.environ) if args.from_github_variables else dict(os.environ)
    manifest = prepare(env, bootstrap.discover_endpoints(), create=[] if args.update_only else None)
    if args.operation != 'check':  # `check` is read-only: it may run before the approved commit is on main
        bootstrap.source_check(env)
    # Validate against the real pinned CLI selector, without authenticating or deploying.
    result = subprocess.run(['node', '-e', "const {endpointSelectors}=require('./scripts/deployment/cli-guards.cjs');"
        "const {createRequire}=require('node:module');const path=require('node:path');"
        "const cli=createRequire(path.join(process.cwd(),'mcp-website/node_modules/firebase-tools/package.json'));"
        "console.log(endpointSelectors(cli,JSON.parse(require('fs').readFileSync(0,'utf8')),['http','event','schedule']))"],
        cwd=ROOT, env=bootstrap.operator_environment(os.environ), input=json.dumps(manifest['bootstrap']['endpoints']),
        text=True, capture_output=True)
    require(result.returncode == 0, 'exact pinned CLI selector for the migration')
    plan = ROOT / '.local/release/migration-production-plan.json'
    if args.operation == 'prepare':
        plan.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        plan.write_text(json.dumps(manifest, sort_keys=True) + '\n')
        print('Public production migration plan prepared offline; no cloud authentication or deployment.')
    elif args.operation == 'check':
        require(env.get('BOOTSTRAP_OPERATOR_EMAIL'), 'named operator')
        read_checks(manifest, bootstrap.operator_cloud(env), ROOT / '.local/release')
        print('Read-only production checks passed: inventory, invokers, retention; traffic record saved; nothing changed.')
    else:
        require(json.loads(plan.read_text()) == manifest, 'approved prepared migration plan')
        apply(manifest, env)
        print('Production migrated: every function carries the release identity; run one ordinary release to confirm.')


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print('Guarded production migration failed: ' + (str(error) if isinstance(error, ValueError) else type(error).__name__),
            file=sys.stderr)
        sys.exit(1)
