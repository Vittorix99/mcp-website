#!/usr/bin/env python3
"""Decides, before anyone is asked to approve it, whether a push to main needs a production release.

Runs outside the protected environment: public health endpoints, git and the run history only. It cannot see the
production variables or the secret versions: after changing those, start the workflow by hand (operation=deploy),
which always asks for production. Any doubt means "needed"; it never decides what gets deployed.
"""
import json
import os

import release

# The code that turns public variables into the configuration digest of each component.
CONFIGURATION_SOURCES = ['scripts/deployment/release.py', '.github/workflows/deploy-environment.yml']
PRODUCTION_JOB = 'production / release'


def previous_production(current_run_id, *, github):
    """The newest earlier production job that was not skipped, as (commit, conclusion), or None."""
    runs = github('actions/workflows/release.yml/runs?branch=main&per_page=30')['workflow_runs']
    for run in runs:  # newest first
        if str(run['id']) == str(current_run_id):
            continue
        for job in github(f"actions/runs/{run['id']}/jobs?per_page=50")['jobs']:
            if job['name'] == PRODUCTION_JOB and job.get('conclusion') != 'skipped':
                return run['head_sha'], job.get('conclusion')
    return None


def changed_files(previous, sha, paths):
    release.command(['git', 'merge-base', '--is-ancestor', previous, sha])
    return release.command(['git', 'diff', '--name-only', previous, sha, '--', *paths]).split()


def reason_to_release(event, sha, run_id, *, github=None, fetch=None, trees=None, changed=None):
    """Why production must be asked for, or None when there is demonstrably nothing to release."""
    if event != 'push':
        return 'started by hand'
    previous = previous_production(run_id, github=github or release.github)
    if previous is None:
        return 'no earlier production release found'
    commit, conclusion = previous
    if conclusion != 'success':
        return 'the last production release did not succeed'
    catalog = json.loads((release.ROOT / 'mcp-backend/functions/config/environment_catalog.json').read_text())
    project = catalog['environments']['production']['project_id']
    wanted = dict(zip(release.COMPONENTS, (trees or release.component_trees)(sha)))
    for component, tree in wanted.items():
        health = (fetch or release.fetch_json)(release.HEALTH_URLS[component].format(project=project))
        if not (health.get('status') == 'ok' and health.get('environment') == 'production'
                and health.get('project_id') == project):
            return f'the live {component} identity is not readable'
        if health.get(component + '_tree') != tree:
            return f'the {component} differs from production'
    if (changed or changed_files)(commit, sha, CONFIGURATION_SOURCES):
        return 'the release configuration code changed'
    return None


def main(env=os.environ):
    try:
        reason = reason_to_release(env.get('GITHUB_EVENT_NAME', ''), env.get('GITHUB_SHA', ''),
            env.get('GITHUB_RUN_ID', ''))
    except Exception as error:  # fail open: an unreadable state is for a person to look at
        reason = f'the check could not complete ({type(error).__name__})'
    message = (f'Production release needed: {reason}.' if reason else
        'Nothing to release to production: no approval requested. After changing production variables or '
        'secrets, run this workflow by hand with operation=deploy.')
    print(message)
    for variable, line in [('GITHUB_OUTPUT', f'needed={"true" if reason else "false"}'), ('GITHUB_STEP_SUMMARY', message)]:
        if env.get(variable):
            with open(env[variable], 'a') as handle:
                handle.write(line + '\n')


if __name__ == '__main__':
    main()
