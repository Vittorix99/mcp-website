"""Release routing uses verified production provenance, never just the last PR diff."""
import copy
import importlib.util
import json
from pathlib import Path
import sys

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts/deployment'))
BASE, HEAD = 'a' * 40, 'b' * 40
BACKEND, SITE, NEW_SITE = 'c' * 40, 'd' * 64, 'e' * 64
BACKEND_DIGEST, SITE_DIGEST = 'f' * 64, '1' * 64


@pytest.fixture
def routing():
    source = ROOT / 'scripts/deployment/release_routing.py'
    if not source.exists():
        pytest.fail('Release routing classifier is not implemented')
    spec = importlib.util.spec_from_file_location('release_routing_under_test', source)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def env(**overrides):
    return dict(GITHUB_REPOSITORY='Vittorix99/mcp-website', GITHUB_REPOSITORY_ID='899139661',
        GITHUB_REF='refs/heads/main', GITHUB_EVENT_NAME='push', GITHUB_SHA=HEAD, GITHUB_RUN_ID='20',
        GITHUB_WORKFLOW_REF='Vittorix99/mcp-website/.github/workflows/release.yml@refs/heads/main',
        GITHUB_ACTOR='Vittorix99', GITHUB_TRIGGERING_ACTOR='Vittorix99', **overrides)


def raw_change(path, status='M', old_mode='100644', new_mode='100644'):
    return f':{old_mode} {new_mode} {"2" * 40} {"3" * 40} {status}\0{path}\0'


def baseline_fixture():
    run = dict(id=10, head_sha=BASE, head_branch='main', path='.github/workflows/release.yml',
        event='push', status='completed', conclusion='success', run_attempt=1,
        repository=dict(id=899139661, full_name='Vittorix99/mcp-website'))
    artifact = dict(id=100, name='release-manifest-production', expired=False, size_in_bytes=500,
        workflow_run=dict(id=10, head_sha=BASE, head_branch='main',
            repository_id=899139661, head_repository_id=899139661))
    manifest = dict(schema=1, environment='production', project='mcp-website-2a1ad', commit=BASE,
        components=dict(backend=dict(tree=BACKEND, digest=BACKEND_DIGEST),
                        site=dict(tree=SITE, digest=SITE_DIGEST)), deployed=['backend', 'hosting'], skipped=[])
    return run, artifact, manifest


def dependencies(routing, *, raw=None, mutation=None):
    run, artifact, manifest = baseline_fixture()
    jobs = [dict(name='production / release', conclusion='success')]
    health = {
        'backend': dict(status='ok', environment='production', project_id='mcp-website-2a1ad',
            backend_tree=BACKEND, configuration_digest=BACKEND_DIGEST),
        'site': dict(status='ok', environment='production', project_id='mcp-website-2a1ad',
            site_tree=SITE, configuration_digest=SITE_DIGEST, release_sha='4' * 40),
    }
    records = dict(run=run, artifact=artifact, manifest=manifest, jobs=jobs, health=health)
    if mutation:
        mutation(records)

    def github(path):
        if path.startswith('actions/workflows/'):
            return {'workflow_runs': [run]}
        if path.endswith('/jobs?per_page=100'):
            return {'total_count': len(jobs), 'jobs': jobs}
        if path.endswith('/artifacts?per_page=100'):
            return {'artifacts': [artifact]}
        pytest.fail('Unexpected GitHub read: ' + path)

    def command(args):
        if args == ['git', 'rev-parse', 'HEAD']:
            return HEAD + '\n'
        if args == ['git', 'merge-base', '--is-ancestor', BASE, HEAD]:
            return ''
        if args == ['git', 'diff', '--raw', '--no-abbrev', '--no-renames', '-z', BASE, HEAD]:
            return raw if raw is not None else raw_change('mcp-website/app/globals.css')
        pytest.fail('Unexpected command: ' + repr(args))

    return dict(github=github, command=command,
        fetch=lambda url: health['backend' if 'cloudfunctions' in url else 'site'],
        artifact_loader=lambda run_id: copy.deepcopy(manifest),
        trees=lambda sha: (BACKEND, SITE if sha == BASE else NEW_SITE))


@pytest.mark.parametrize('path,mode', [
    ('mcp-website/app/globals.css', 'fast'),
    ('mcp-website/app/style/modal.css', 'fast'),
    ('mcp-website/public/patterns/new image.png', 'fast'),
    ('mcp-website/public/fonts/example.woff2', 'fast'),
    ('mcp-website/public/content/about.txt', 'fast'),
    ('docs/operations/guide.md', 'none'),
    ('scripts/tests/test_example.py', 'none'),
    ('README.md', 'none'),
    ('mcp-backend/functions/tests/test_example.py', 'normal'),
    ('mcp-website/tests/test_example.cjs', 'normal'),
    ('mcp-backend/functions/services/payment.py', 'normal'),
    ('mcp-website/app/page.jsx', 'normal'),
    ('mcp-website/public/icon.svg', 'normal'),
    ('mcp-website/public/content/legal.html', 'normal'),
    ('mcp-website/app/manifest.json', 'normal'),
    ('scripts/deployment/release_routing_policy.json', 'normal'),
    ('.github/workflows/release.yml', 'normal'),
    ('mcp-website/public/.hidden/logo.png', 'normal'),
])
def test_routes_the_entire_verified_change_set(routing, path, mode):
    result = routing.decide(env(), **dependencies(routing, raw=raw_change(path)))
    assert result['mode'] == mode
    assert result['baseline_sha'] == BASE
    if mode == 'fast':
        assert result['fast_backend_tree'] == BACKEND
        assert result['fast_backend_digest'] == BACKEND_DIGEST
        assert result['fast_site_digest'] == SITE_DIGEST


@pytest.mark.parametrize('raw', [
    raw_change('mcp-backend/functions/payment.py') + raw_change('mcp-website/app/globals.css'),
    raw_change('docs/guide.md') + raw_change('mcp-website/app/globals.css'),
    raw_change('mcp-website/public/logo.png', status='D', new_mode='000000'),
    raw_change('mcp-website/public/old.png', status='D', new_mode='000000') +
        raw_change('mcp-website/public/new.png', status='A', old_mode='000000'),
    raw_change('mcp-website/public/logo.png', new_mode='120000'),
    raw_change('mcp-website/app/globals.css', new_mode='100755'),
])
def test_pending_backend_mixed_changes_deletions_renames_symlinks_and_modes_are_normal(routing, raw):
    assert routing.decide(env(), **dependencies(routing, raw=raw))['mode'] == 'normal'


def test_added_regular_asset_is_fast_and_an_empty_verified_diff_does_not_deploy(routing):
    raw = raw_change('mcp-website/public/new.png', status='A', old_mode='000000')
    assert routing.decide(env(), **dependencies(routing, raw=raw))['mode'] == 'fast'
    assert routing.decide(env(), **dependencies(routing, raw=''))['mode'] == 'none'


@pytest.mark.parametrize('mutation', [
    lambda r: r['run'].update(conclusion='failure'),
    lambda r: r['run'].update(status='in_progress'),
    lambda r: r['run'].update(run_attempt=2),
    lambda r: r['run'].update(head_branch='untrusted'),
    lambda r: r['run']['repository'].update(id=1),
    lambda r: r['jobs'][0].update(conclusion='failure'),
    lambda r: r['jobs'][0].update(conclusion=None),
    lambda r: r['artifact'].update(expired=True),
    lambda r: r['artifact']['workflow_run'].update(head_sha='5' * 40),
    lambda r: r['manifest'].update(commit='6' * 40),
    lambda r: r['manifest'].update(environment='staging'),
    lambda r: r['manifest'].update(project='other-project'),
    lambda r: r['health']['backend'].update(backend_tree='7' * 40),
    lambda r: r['health']['site'].update(configuration_digest='8' * 64),
    lambda r: r['health']['backend'].update(project_id='other-project'),
])
def test_unverified_production_never_selects_fast_or_no_deploy(routing, mutation):
    assert routing.decide(env(), **dependencies(routing, mutation=mutation))['mode'] == 'normal'


def test_a_failed_latest_production_is_not_hidden_by_an_older_success(routing):
    args = dependencies(routing)
    original = args['github']
    def github(path):
        result = original(path)
        if 'workflow_runs' in result:
            latest = copy.deepcopy(result['workflow_runs'][0])
            latest['id'] = 11
            latest['conclusion'] = 'failure'
            result['workflow_runs'].insert(0, latest)
        if path == 'actions/runs/11/jobs?per_page=100':
            return {'total_count': 1, 'jobs': [{'name': 'production / release', 'conclusion': 'failure'}]}
        return result
    args['github'] = github
    assert routing.decide(env(), **args)['mode'] == 'normal'


def test_an_unreadable_baseline_does_not_expose_details(routing, tmp_path, monkeypatch, capsys):
    args = dependencies(routing)
    args['artifact_loader'] = lambda _: (_ for _ in ()).throw(RuntimeError('PRIVATE_SENTINEL'))
    result = routing.decide(env(), **args)
    assert result['mode'] == 'normal'
    assert 'PRIVATE_SENTINEL' not in json.dumps(result)
    monkeypatch.setattr(routing, 'decide', lambda _: result)
    routing.main(dict(env(), GITHUB_OUTPUT=str(tmp_path / 'output')))
    assert 'mode=normal\n' in (tmp_path / 'output').read_text()
    assert 'PRIVATE_SENTINEL' not in capsys.readouterr().out


def test_manual_auto_is_normal_without_reading_cloud_or_history(routing):
    args = dependencies(routing)
    args['github'] = lambda _: pytest.fail('Manual auto must not depend on the baseline')
    assert routing.decide(dict(env(), GITHUB_EVENT_NAME='workflow_dispatch'), **args)['mode'] == 'normal'


def test_explicit_owner_emergency_is_pinned_to_the_run_and_requires_static_baseline(routing):
    args = dependencies(routing)
    request = dict(env(), GITHUB_EVENT_NAME='workflow_dispatch', RELEASE_MODE_REQUEST='emergency',
        RELEASE_OPERATION='deploy', RELEASE_EMERGENCY_REASON='Owner requested incident correction')
    result = routing.decide(request, **args)
    assert result['mode'] == 'emergency' and result['fast_backend_tree'] == BACKEND
    args['github'] = lambda _: {}
    assert routing.decide(request, **args)['mode'] == 'normal'


@pytest.mark.parametrize('path', ['mcp-backend/functions/main.py', 'mcp-website/services/paypal.js',
                                  'scripts/staging/paypal_sandbox.py', '.github/workflows/release.yml'])
def test_accumulated_checkout_changes_require_staging_even_for_emergency(routing, path):
    request = dict(env(), GITHUB_EVENT_NAME='workflow_dispatch', RELEASE_MODE_REQUEST='emergency',
                   RELEASE_OPERATION='deploy', RELEASE_EMERGENCY_REASON='Owner requested incident correction')
    args = dependencies(routing, raw=raw_change(path) + raw_change('mcp-website/app/globals.css'))
    assert routing.decide(request, **args)['mode'] == 'normal'


@pytest.mark.parametrize('override', [
    {'GITHUB_EVENT_NAME': 'push'}, {'GITHUB_ACTOR': 'other'}, {'GITHUB_TRIGGERING_ACTOR': 'other'},
    {'RELEASE_OPERATION': 'rollback'}, {'RELEASE_OPERATION': 'verify'},
    {'RELEASE_EMERGENCY_REASON': ''}, {'RELEASE_EMERGENCY_REASON': 'bad\nmode=fast'},
])
def test_invalid_emergency_requests_fail_instead_of_selecting_another_route(routing, override):
    request = dict(env(), GITHUB_EVENT_NAME='workflow_dispatch', RELEASE_MODE_REQUEST='emergency',
        RELEASE_OPERATION='deploy', RELEASE_EMERGENCY_REASON='Incident correction')
    request.update(override)
    with pytest.raises(ValueError):
        routing.decide(request, **dependencies(routing))


def test_raw_git_paths_are_not_split_on_spaces_or_newlines(routing):
    path = 'mcp-website/public/unusual name\nimage.png'
    assert routing.parse_changes(raw_change(path))[0][3] == path
    result = routing.decide(env(), **dependencies(routing, raw=raw_change(path)))
    assert '\n' not in result['reason']


@pytest.mark.parametrize('mutation', [
    lambda r: r['artifact']['workflow_run'].update(head_repository_id=1),
    lambda r: r['run'].update(path='.github/workflows/other.yml'),
    lambda r: r['manifest']['components']['backend'].update(digest='invalid'),
    lambda r: r['health']['site'].update(environment='staging'),
])
def test_further_provenance_mismatches_are_normal(routing, mutation):
    assert routing.decide(env(), **dependencies(routing, mutation=mutation))['mode'] == 'normal'


@pytest.mark.parametrize('artifacts', [[], [dict(name='release-manifest-production')] * 2])
def test_missing_or_ambiguous_manifest_artifacts_are_normal(routing, artifacts):
    args = dependencies(routing)
    original = args['github']
    args['github'] = lambda path: {'artifacts': artifacts} if '/artifacts?' in path else original(path)
    assert routing.decide(env(), **args)['mode'] == 'normal'


def test_non_ancestor_or_invalid_policy_cannot_skip_staging(routing):
    args = dependencies(routing)
    original = args['command']
    def command(argv):
        if argv[1] == 'merge-base':
            raise ValueError('PRIVATE_SENTINEL')
        return original(argv)
    args['command'] = command
    result = routing.decide(env(), **args)
    assert result['mode'] == 'normal' and 'PRIVATE_SENTINEL' not in json.dumps(result)
    assert routing.decide(env(), **dependencies(routing), policy={'schema': 99})['mode'] == 'normal'


def test_raw_parser_consumes_real_git_output_and_keeps_renames_normal(routing, tmp_path):
    import subprocess
    def git(*args):
        return subprocess.run(['git', *args], cwd=tmp_path, capture_output=True, text=True, check=True).stdout.strip('\n')
    git('init', '-q')
    original = tmp_path / 'mcp-website/public/old image.png'
    original.parent.mkdir(parents=True)
    original.write_bytes(b'fixture')
    git('add', '.')
    before = git('write-tree')
    original.rename(original.with_name('new image.png'))
    git('add', '-A')
    after = git('write-tree')
    raw = git('diff', '--raw', '--no-abbrev', '--no-renames', '-z', before, after)
    changes = routing.parse_changes(raw)
    assert {change[0] for change in changes} == {'A', 'D'}
    assert routing.classify_changes(changes, json.loads(routing.POLICY.read_text())) == 'normal'


def test_another_workflow_cannot_select_a_release_route(routing):
    request = dict(env(), GITHUB_WORKFLOW_REF='Vittorix99/mcp-website/.github/workflows/other.yml@refs/heads/main')
    with pytest.raises(ValueError):
        routing.decide(request, **dependencies(routing))


@pytest.mark.parametrize('mutation', [
    lambda r: r['manifest'].update(schema=True),
    lambda r: r['run'].update(run_attempt=True),
])
def test_boolean_values_are_not_manifest_schema_or_run_attempt_numbers(routing, mutation):
    assert routing.decide(env(), **dependencies(routing, mutation=mutation))['mode'] == 'normal'
