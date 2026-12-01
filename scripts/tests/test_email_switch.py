import importlib.util
from pathlib import Path
import subprocess

import pytest

SCRIPTS = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location('email_switch', SCRIPTS / 'ci/email_switch.py')
email_switch = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(email_switch)

SHA, EARLIER, RELEASED = 'a' * 40, 'c' * 40, 'd' * 40


def env(**overrides):
    return {'GITHUB_EVENT_NAME': 'push', 'GITHUB_SHA': SHA, 'GITHUB_REPOSITORY': 'Vittorix99/mcp-website',
            'GITHUB_RUN_ID': '30', 'ROUTE_MODE': 'normal', **overrides}


def pull(**overrides):
    return {'number': 7, 'merged_at': '2026-12-01T00:00:00Z', 'merge_commit_sha': SHA, 'base': {'ref': 'main'},
            'labels': [{'name': 'test-email'}], **overrides}


def github(pulls=None, runs=((20, 'success', RELEASED),)):
    """`pulls` maps a commit to its pull requests; `runs` are (id, production conclusion, commit), newest first."""
    def api(path):
        if '/workflows/release.yml/runs' in path:
            return {'workflow_runs': [{'id': number, 'head_sha': sha} for number, _, sha in runs]}
        if path.endswith('/jobs?per_page=100'):
            number = int(path.split('/')[-2])
            conclusion = next(result for found, result, _ in runs if found == number)
            return {'jobs': [{'name': 'staging / release', 'conclusion': 'success'},
                             {'name': 'production / release', 'conclusion': conclusion}]}
        return (pulls or {}).get(path.split('/')[-2], [])
    return api


def decide(pulls=None, commits=(SHA,), **overrides):
    return email_switch.decide(env(**overrides), api=github(pulls), commits=lambda base, sha: list(commits))


def never(path):
    raise AssertionError('GitHub must not be read')


@pytest.mark.parametrize('route', ['normal', 'none'])
def test_the_label_on_a_merged_pull_request_requests_the_tests(route):
    assert decide({SHA: [pull()]}, ROUTE_MODE=route)[0] == 'run'


def test_an_earlier_labelled_merge_still_requests_the_tests():
    # Its run was cancelled by this newer push, or failed: production has not received it.
    found = {EARLIER: [pull(number=6, merge_commit_sha=EARLIER)], SHA: [pull(labels=[])]}
    mode, reason = decide(found, commits=(SHA, EARLIER))
    assert mode == 'run' and '#6' in reason


@pytest.mark.parametrize('found', [[], [pull(labels=[])], [pull(labels=[{'name': 'test-email-later'}])],
                                   [pull(merged_at=None)], [pull(merge_commit_sha='b' * 40)],
                                   [pull(base={'ref': 'feature'})]])
def test_a_push_without_that_label_stays_off(found):
    assert decide({SHA: found})[0] == 'off'


def test_the_range_starts_at_the_last_successful_production_release():
    runs = ((30, None, SHA), (29, 'skipped', 'e' * 40), (28, 'failure', EARLIER), (27, 'cancelled', 'f' * 40),
            (20, 'success', RELEASED), (10, 'success', 'b' * 40))
    asked = []
    email_switch.decide(env(), api=github(runs=runs), commits=lambda base, sha: asked.append((base, sha)) or [])
    assert asked == [(RELEASED, SHA)]


def test_without_a_known_production_release_the_switch_is_undetermined():
    with pytest.raises(ValueError):
        email_switch.decide(env(), api=github(runs=((28, 'failure', EARLIER),)), commits=lambda *a: [])


def test_history_is_read_along_main_only(tmp_path, monkeypatch):
    def git(*args):
        return subprocess.run(['git', '-c', 'user.name=t', '-c', 'user.email=t@example.test', *args], cwd=tmp_path,
                              check=True, capture_output=True, text=True).stdout.strip()

    def commit(message):
        git('commit', '--allow-empty', '-q', '-m', message)
        return git('rev-parse', 'HEAD')
    git('init', '-q', '-b', 'main')
    base = commit('released')
    git('checkout', '-q', '-b', 'feature')
    commit('work')
    git('checkout', '-q', 'main')
    git('merge', '-q', '--no-ff', 'feature', '-m', 'merge')
    merged = git('rev-parse', 'HEAD')
    direct = commit('squash')
    monkeypatch.chdir(tmp_path)
    assert email_switch.merged_since(base, direct) == [direct, merged]
    with pytest.raises(subprocess.CalledProcessError):
        email_switch.merged_since(direct, base)  # not an ancestor: never guess


def test_the_production_job_name_matches_the_production_gate(monkeypatch):
    monkeypatch.syspath_prepend(str(SCRIPTS / 'deployment'))
    import production_gate
    assert email_switch.PRODUCTION_JOB == production_gate.PRODUCTION_JOB


@pytest.mark.parametrize('overrides', [dict(ROUTE_MODE='fast'), dict(ROUTE_MODE='emergency'), dict(ROUTE_MODE=''),
                                       dict(RELEASE_OPERATION='verify'), dict(RELEASE_OPERATION='rollback')])
def test_runs_that_do_not_update_staging_never_test_nor_read_github(overrides):
    assert email_switch.decide(env(**overrides), api=never)[0] == 'off'


@pytest.mark.parametrize('choice,expected', [('', 'off'), ('off', 'off'), ('run', 'run'), ('window', 'window')])
def test_a_manual_deploy_follows_the_choice_only(choice, expected):
    values = env(GITHUB_EVENT_NAME='workflow_dispatch', RELEASE_OPERATION='deploy', EMAIL_TESTS_INPUT=choice)
    assert email_switch.decide(values, api=never)[0] == expected


@pytest.mark.parametrize('overrides', [dict(GITHUB_EVENT_NAME='workflow_dispatch', EMAIL_TESTS_INPUT='yes'),
                                       dict(GITHUB_EVENT_NAME='pull_request')])
def test_unknown_requests_are_refused(overrides):
    with pytest.raises(ValueError):
        email_switch.decide(env(**overrides), api=never)


def test_an_unreadable_label_fails_without_an_output_or_details(tmp_path, monkeypatch, capsys):
    def broken(values):
        raise RuntimeError('token in message')
    monkeypatch.setattr(email_switch, 'decide', broken)
    output = tmp_path / 'output'
    assert email_switch.main(env(GITHUB_OUTPUT=str(output))) == 1
    error = capsys.readouterr().err
    assert not output.exists() and 'token in message' not in error and 'Do not use "Re-run jobs"' in error


def test_the_summary_says_whether_tests_were_requested_or_skipped(tmp_path):
    output, summary = tmp_path / 'output', tmp_path / 'summary'
    values = env(RELEASE_OPERATION='verify', GITHUB_OUTPUT=str(output), GITHUB_STEP_SUMMARY=str(summary))
    assert email_switch.main(values) == 0
    assert output.read_text() == 'mode=off\n' and 'skipped (not a deploy)' in summary.read_text()
