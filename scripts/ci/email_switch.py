#!/usr/bin/env python3
"""Decide whether this release runs the staging email tests. Off unless someone asked.

Manual deploy: the `email_tests` choice (off, run, window). Push to main: the `test-email` label, put on a merged
pull request on the owner's request. The request stands until a production release succeeds: every pull request merged
since the last one is checked, because a newer push can cancel a waiting run and a failed test must not be bypassed by
the next merge. Fast, emergency, verify and rollback runs never test: staging is not updated.
If the labels cannot be read the job fails, so a requested test is never skipped silently on the way to production.
"""
import json
import os
import subprocess
import sys

LABEL = 'test-email'
CHOICES = ('off', 'run', 'window')
PRODUCTION_JOB = 'production / release'
RETRY = ('Do not use "Re-run jobs": a second attempt cannot be rolled back. '
         'Start a new "Release main" run by hand and choose email_tests.')


def gh_json(path):
    out = subprocess.run(['gh', 'api', path], capture_output=True, text=True, check=True).stdout
    return json.loads(out)


def released_commit(env, api):
    """Commit of the newest earlier run whose production job succeeded."""
    repository = env['GITHUB_REPOSITORY']
    runs = api(f'repos/{repository}/actions/workflows/release.yml/runs?branch=main&per_page=50')['workflow_runs']
    for run in runs:  # newest first
        if str(run['id']) == env['GITHUB_RUN_ID']:
            continue
        jobs = api(f"repos/{repository}/actions/runs/{run['id']}/jobs?per_page=100")['jobs']
        if any(job['name'] == PRODUCTION_JOB and job.get('conclusion') == 'success' for job in jobs):
            return run['head_sha']
    raise ValueError('no successful production release found')


def merged_since(base, sha):
    """Commits that main itself gained after `base` (one per merged pull request)."""
    subprocess.run(['git', 'merge-base', '--is-ancestor', base, sha], check=True)
    out = subprocess.run(['git', 'rev-list', '--first-parent', f'{base}..{sha}'], capture_output=True, text=True,
                         check=True).stdout
    return out.split()


def decide(env, *, api=gh_json, commits=merged_since):
    """Return (mode, reason); raise when the request cannot be determined."""
    if (env.get('RELEASE_OPERATION') or 'deploy') != 'deploy':
        return 'off', 'not a deploy'
    if env.get('ROUTE_MODE') not in ('normal', 'none'):
        return 'off', 'this release route does not update staging'
    event = env.get('GITHUB_EVENT_NAME')
    if event == 'workflow_dispatch':
        choice = env.get('EMAIL_TESTS_INPUT') or 'off'
        if choice not in CHOICES:
            raise ValueError('unknown email_tests choice')
        return choice, 'manual choice'
    if event != 'push':
        raise ValueError('unexpected event')
    for sha in commits(released_commit(env, api), env['GITHUB_SHA']):
        for pull in api(f"repos/{env['GITHUB_REPOSITORY']}/commits/{sha}/pulls"):
            if (pull.get('merged_at') and pull.get('merge_commit_sha') == sha and
                    pull.get('base', {}).get('ref') == 'main' and
                    any(label.get('name') == LABEL for label in pull.get('labels', []))):
                return 'run', f"label {LABEL} on pull request #{pull['number']}, not yet released to production"
    return 'off', f'no {LABEL} label since the last production release'


def main(env=os.environ):
    try:
        mode, reason = decide(env)
    except Exception as error:
        print(f'Email test switch could not be determined ({type(error).__name__}). {RETRY}', file=sys.stderr)
        return 1
    wording = {'off': 'skipped', 'run': 'requested', 'window': 'not run, mail window requested'}[mode]
    line = f'Staging email tests: {wording} ({reason}).'
    print(line)
    for key, text in (('GITHUB_OUTPUT', f'mode={mode}'), ('GITHUB_STEP_SUMMARY', line)):
        if env.get(key):
            with open(env[key], 'a', encoding='utf-8') as handle:
                handle.write(text + '\n')
    return 0


if __name__ == '__main__':
    sys.exit(main())
