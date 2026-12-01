import importlib.util
from pathlib import Path
import sys

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts/deployment'))
spec = importlib.util.spec_from_file_location('production_gate', ROOT / 'scripts/deployment/production_gate.py')
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)

PROJECT = 'mcp-website-2a1ad'
SHA, EARLIER = 'a' * 40, 'b' * 40


def history(*runs):
    """runs: (run_id, head_sha, production job conclusion or None for no production job), newest first."""
    def github(path):
        if path.startswith('actions/workflows/'):
            return {'workflow_runs': [{'id': run_id, 'head_sha': sha} for run_id, sha, _ in runs]}
        run_id = int(path.split('/')[2])
        conclusion = next(c for r, _, c in runs if r == run_id)
        jobs = [{'name': 'staging / release', 'conclusion': 'success'}]
        return {'jobs': jobs + ([] if conclusion is None else [{'name': gate.PRODUCTION_JOB, 'conclusion': conclusion}])}
    return github


def live(backend='backend-tree', site='site-tree', **overrides):
    def fetch(url):
        component, tree = ('backend', backend) if 'cloudfunctions' in url else ('site', site)
        assert PROJECT in url
        return {'status': 'ok', 'environment': 'production', 'project_id': PROJECT, component + '_tree': tree, **overrides}
    return fetch


def decide(**overrides):
    arguments = dict(github=history((2, SHA, None), (1, EARLIER, 'success')), fetch=live(),
        trees=lambda sha: ('backend-tree', 'site-tree'), changed=lambda *a: [])
    arguments.update(overrides)
    return gate.reason_to_release(arguments.pop('event', 'push'), SHA, 2, **arguments)


def test_identical_components_after_a_successful_release_need_no_approval():
    seen = []
    assert decide(changed=lambda *a: seen.append(a) or []) is None
    assert seen == [(EARLIER, SHA, gate.CONFIGURATION_SOURCES)]


@pytest.mark.parametrize('overrides, reason', [
    (dict(event='workflow_dispatch'), 'by hand'),
    (dict(fetch=live(backend='old')), 'backend differs'),
    (dict(fetch=live(site='old')), 'site differs'),
    (dict(fetch=live(status='degraded')), 'not readable'),
    (dict(fetch=live(environment='staging')), 'not readable'),
    (dict(fetch=live(project_id='other')), 'not readable'),
    (dict(changed=lambda *a: ['scripts/deployment/release.py']), 'configuration code changed'),
    (dict(github=history((2, SHA, None))), 'no earlier production release'),
    (dict(github=history((1, EARLIER, 'skipped'))), 'no earlier production release'),
    (dict(github=history((1, EARLIER, 'failure'))), 'did not succeed'),
    (dict(github=history((1, EARLIER, 'cancelled'))), 'did not succeed'),
    (dict(github=history((1, EARLIER, None), (0, EARLIER, 'failure'))), 'did not succeed'),
])
def test_every_difference_or_doubt_asks_for_production(overrides, reason):
    assert reason in decide(**overrides)


def test_skipped_production_jobs_are_not_the_reference_and_the_current_run_is_ignored():
    github = history((2, SHA, 'success'), (1, EARLIER, 'skipped'), (0, 'c' * 40, 'success'))
    assert gate.previous_production(2, github=github) == ('c' * 40, 'success')


def test_a_broken_check_asks_for_production_without_leaking_the_error(tmp_path, monkeypatch, capsys):
    def broken(*args, **kwargs):
        raise RuntimeError('SENTINEL')
    monkeypatch.setattr(gate, 'reason_to_release', broken)
    output = tmp_path / 'output'
    gate.main({'GITHUB_OUTPUT': str(output)})
    assert output.read_text() == 'needed=true\n'
    assert 'SENTINEL' not in capsys.readouterr().out


def test_the_output_is_false_only_without_a_reason(tmp_path, monkeypatch):
    monkeypatch.setattr(gate, 'reason_to_release', lambda *a, **k: None)
    output = tmp_path / 'output'
    gate.main({'GITHUB_OUTPUT': str(output)})
    assert output.read_text() == 'needed=false\n'


def test_the_workflow_asks_for_production_unless_the_gate_says_false():
    import yaml
    jobs = yaml.safe_load((ROOT / '.github/workflows/release.yml').read_text())['jobs']
    check = jobs['production-gate']
    assert 'environment' not in check and check['permissions'] == {'contents': 'read', 'actions': 'read'}
    assert check['needs'] == ['gate', 'route', 'staging', 'email-switch', 'email-tests'] and check['outputs'] == {'needed': '${{ steps.gate.outputs.needed }}'}
    assert jobs['production']['needs'] == ['gate', 'route', 'staging', 'production-gate']
    # Full normal/direct/failure behavior is evaluated in test_release_workflow_routing.py.
    for guard in ["!cancelled()", "vars.ENABLE_PRODUCTION_DEPLOY == 'true'",
                  "needs.production-gate.result == 'success'", "needs.production-gate.outputs.needed != 'false'"]:
        assert guard in jobs['production']['if']
    assert any('production_gate.py' in step.get('run', '') for step in check['steps'])
