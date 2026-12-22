#!/usr/bin/env python3
"""Choose a release route from the complete, verified production-to-candidate diff. No cloud credentials."""
import json
import os
from pathlib import Path
import re
import sys
import tempfile

import release

POLICY = Path(__file__).with_name('release_routing_policy.json')
RAW_ENTRY = re.compile(r':([0-7]{6}) ([0-7]{6}) [0-9a-f]{40} [0-9a-f]{40} ([A-Z][0-9]*)')
PRODUCTION_JOB = 'production / release'


def parse_changes(raw):
    if not raw:
        return []
    parts = raw.split('\0')
    release.require(parts[-1] == '' and len(parts[:-1]) % 2 == 0, 'complete raw git diff')
    changes = []
    for index in range(0, len(parts) - 1, 2):
        match = RAW_ENTRY.fullmatch(parts[index])
        release.require(match is not None and bool(parts[index + 1]), 'raw git diff entry')
        old_mode, new_mode, status = match.groups()
        changes.append((status, old_mode, new_mode, parts[index + 1]))
    return changes


def canonical_path(path):
    return isinstance(path, str) and bool(path) and not path.startswith('/') and '\\' not in path and all(
        part and not part.startswith('.') for part in path.split('/')) and not any(
        ord(char) < 32 or ord(char) == 127 for char in path)


def classify_changes(changes, policy):
    release.require(isinstance(policy, dict) and type(policy.get('schema')) is int and policy['schema'] == 1 and
        set(policy) == {'schema', 'fast'} and isinstance(policy['fast'], list), 'versioned routing policy')
    for rule in policy['fast']:
        release.require(isinstance(rule, dict) and set(rule) in ({'path'}, {'prefix', 'suffixes'}), 'fast allowlist rule')
        if 'path' in rule:
            release.require(canonical_path(rule['path']), 'fast allowlist path')
        else:
            release.require(isinstance(rule['prefix'], str) and rule['prefix'].endswith('/') and
                canonical_path(rule['prefix'][:-1]) and isinstance(rule['suffixes'], list) and
                bool(rule['suffixes']) and all(isinstance(suffix, str) and
                    re.fullmatch(r'\.[a-z0-9]+', suffix) for suffix in rule['suffixes']), 'fast allowlist prefix')
    kinds = set()
    for status, old_mode, new_mode, path in changes:
        if (status not in {'A', 'M'} or new_mode != '100644' or
                old_mode != ('000000' if status == 'A' else '100644') or not canonical_path(path)):
            return 'normal'
        if path == 'README.md' or path.startswith(('docs/', 'scripts/tests/')):
            kinds.add('none')
        elif any(path == rule.get('path') or ('prefix' in rule and path.startswith(rule['prefix']) and
                any(path.endswith(suffix) for suffix in rule['suffixes'])) for rule in policy['fast']):
            kinds.add('fast')
        else:
            return 'normal'
    return 'none' if not kinds or kinds == {'none'} else 'fast' if kinds == {'fast'} else 'normal'


def previous_production(run_id, github):
    records = github('actions/workflows/release.yml/runs?branch=main&per_page=30')['workflow_runs']
    for run in records:
        if str(run.get('id')) == str(run_id):
            continue
        release.require(type(run.get('id')) is int and run['id'] > 0, 'previous run identity')
        result = github(f"actions/runs/{run['id']}/jobs?per_page=100")
        jobs = result['jobs']
        release.require(result['total_count'] == len(jobs), 'complete previous job inventory')
        production = [job for job in jobs if job.get('name') == PRODUCTION_JOB and job.get('conclusion') != 'skipped']
        if not production:
            continue
        release.validate_snapshot_run(run)
        release.require(type(run.get('run_attempt')) is int and run['conclusion'] == 'success' and len(production) == 1 and
            production[0].get('conclusion') == 'success', 'last production release succeeded')
        return run
    raise release.ValidationFailure('previous production release available')


def load_artifact(run_id):
    with tempfile.TemporaryDirectory(prefix='mcp-release-routing-') as directory:
        release.command(['gh', 'run', 'download', str(run_id), '--repo', release.REPOSITORY,
            '--name', 'release-manifest-production', '--dir', directory])
        path = Path(directory) / 'release-production.json'
        release.require(path.is_file() and not path.is_symlink() and path.stat().st_size <= 65536,
            'bounded production release manifest')
        return json.loads(path.read_text())


def verified_baseline(run, github, fetch, artifact_loader, trees):
    artifacts = github(f"actions/runs/{run['id']}/artifacts?per_page=100")['artifacts']
    found = [item for item in artifacts if item.get('name') == 'release-manifest-production']
    release.require(len(found) == 1, 'one production manifest artifact')
    artifact = found[0]
    origin = artifact.get('workflow_run', {})
    release.require(artifact.get('expired') is False and type(artifact.get('size_in_bytes')) is int and
        0 < artifact['size_in_bytes'] <= 65536 and origin.get('id') == run['id'] and
        origin.get('head_sha') == run['head_sha'] and origin.get('head_branch') == 'main' and
        origin.get('repository_id') == release.REPOSITORY_ID and
        origin.get('head_repository_id') == release.REPOSITORY_ID, 'production artifact provenance')
    manifest = artifact_loader(run['id'])
    catalog = json.loads((release.ROOT / 'mcp-backend/functions/config/environment_catalog.json').read_text())
    project = catalog['environments']['production']['project_id']
    release.require(isinstance(manifest, dict) and type(manifest.get('schema')) is int and manifest['schema'] == 1 and
        manifest.get('commit') == run['head_sha'] and manifest.get('environment') == 'production' and
        manifest.get('project') == project and set(manifest.get('components', {})) == set(release.COMPONENTS),
        'production manifest identity')
    source_trees = trees(run['head_sha'])
    for component, source_tree, pattern in zip(release.COMPONENTS, source_trees, (release.SHA, release.DIGEST)):
        identity = manifest['components'][component]
        release.require(isinstance(identity, dict) and set(identity) == {'tree', 'digest'} and
            isinstance(identity['tree'], str) and re.fullmatch(pattern, identity['tree']) and
            identity['tree'] == source_tree and isinstance(identity['digest'], str) and
            re.fullmatch(release.DIGEST, identity['digest']), 'manifest matches production source')
        health = fetch(release.HEALTH_URLS[component].format(project=project))
        release.validate_health(health, manifest, component)
    return manifest


def decision(mode, reason, baseline_sha='', components=None):
    proof = components if mode in {'fast', 'emergency'} else None
    return dict(mode=mode, reason=reason, baseline_sha=baseline_sha,
        fast_backend_tree=proof['backend']['tree'] if proof else '',
        fast_backend_digest=proof['backend']['digest'] if proof else '',
        fast_site_digest=proof['site']['digest'] if proof else '')


def decide(env, *, github=None, fetch=None, command=None, artifact_loader=None, trees=None, policy=None):
    command = command or release.command
    sha = env.get('GITHUB_SHA', '')
    release.require(env.get('GITHUB_REPOSITORY') == release.REPOSITORY and
        str(env.get('GITHUB_REPOSITORY_ID')) == str(release.REPOSITORY_ID) and
        env.get('GITHUB_WORKFLOW_REF') == f'{release.REPOSITORY}/{release.WORKFLOW}@refs/heads/main' and
        env.get('GITHUB_REF') == 'refs/heads/main' and env.get('GITHUB_EVENT_NAME') in {'push', 'workflow_dispatch'} and
        bool(re.fullmatch(release.SHA, sha)) and bool(re.fullmatch(r'[1-9][0-9]*', env.get('GITHUB_RUN_ID', ''))) and
        command(['git', 'rev-parse', 'HEAD']).strip() == sha, 'trusted main routing source')
    requested = env.get('RELEASE_MODE_REQUEST') or 'auto'
    operation = env.get('RELEASE_OPERATION') or 'deploy'
    release.require(requested in {'auto', 'emergency'} and operation in {'deploy', 'verify', 'rollback'}, 'routing request')
    if requested == 'emergency':
        release.validate_emergency_request(env)
    elif operation != 'deploy' or env['GITHUB_EVENT_NAME'] == 'workflow_dispatch':
        return decision('normal', 'manual operation requires the normal route')
    try:
        run = previous_production(env['GITHUB_RUN_ID'], github or release.github)
        command(['git', 'merge-base', '--is-ancestor', run['head_sha'], sha])
        manifest = verified_baseline(run, github or release.github, fetch or release.fetch_json,
            artifact_loader or load_artifact, trees or release.component_trees)
        raw = command(['git', 'diff', '--raw', '--no-abbrev', '--no-renames', '-z', run['head_sha'], sha])
        mode = classify_changes(parse_changes(raw), json.loads(POLICY.read_text()) if policy is None else policy)
        if mode == 'fast':
            release.require((trees or release.component_trees)(sha)[0] == manifest['components']['backend']['tree'],
                'fast route keeps the production backend source')
            if requested == 'emergency':
                return decision('emergency', 'verified static owner emergency deploy', run['head_sha'], manifest['components'])
        return decision(mode, {'none': 'no distributable changes', 'fast': 'only approved static changes',
            'normal': 'changes require staging'}[mode], run['head_sha'], manifest['components'])
    except Exception:
        return decision('normal', 'production baseline or routing proof could not be verified')


def main(env=os.environ):
    result = decide(env)
    audit = dict(event='release_route', sha=env.get('GITHUB_SHA'), **result)
    if result['mode'] == 'emergency':
        audit.update(owner=env.get('GITHUB_ACTOR'), emergency_reason=env['RELEASE_EMERGENCY_REASON'].strip())
    print(json.dumps(audit, sort_keys=True))
    if env.get('GITHUB_OUTPUT'):
        with open(env['GITHUB_OUTPUT'], 'a') as handle:
            for key, value in result.items():
                release.require(isinstance(value, str) and '\n' not in value and '\r' not in value, 'safe routing output')
                handle.write(f'{key}={value}\n')
    if env.get('GITHUB_STEP_SUMMARY'):
        with open(env['GITHUB_STEP_SUMMARY'], 'a') as handle:
            handle.write('Release route: ' + result['mode'] + '. ' + result['reason'] + '.\n')


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        release.report_failure('routing', error)
        sys.exit(1)
