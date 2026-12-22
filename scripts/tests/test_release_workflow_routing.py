"""Evaluate the real workflow conditions across release outcomes, including intentional skips."""
import ast
from pathlib import Path
import re

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]


def workflow():
    return yaml.safe_load((ROOT / '.github/workflows/release.yml').read_text())


def runs(job, *, mode='normal', gate='success', route='success', staging='success',
         production_gate='success', needed='true', cancelled=False, staging_enabled='true',
         production_enabled='true', event='push', operation='deploy', email='off', tests='skipped', switch='success', sandbox_sha='a'*40):
    context = {
        'needs.staging.outputs.sandbox_sha': sandbox_sha, 'github.sha': 'a'*40,
        'needs.gate.result': gate, 'needs.route.result': route, 'needs.route.outputs.mode': mode,
        'needs.staging.result': staging, 'needs.production-gate.result': production_gate,
        'needs.production-gate.outputs.needed': needed,
        'needs.email-switch.result': switch, 'needs.email-switch.outputs.mode': email, 'needs.email-tests.result': tests,
        'vars.ENABLE_STAGING_DEPLOY': staging_enabled, 'vars.ENABLE_PRODUCTION_DEPLOY': production_enabled,
        'github.event_name': event, 'inputs.operation': operation,
    }
    expression = workflow()['jobs'][job]['if'].strip()
    # GitHub adds an implicit success() unless a status function is present. Every release condition must be explicit.
    assert 'cancelled()' in expression
    expression = re.sub(r'\b(?:needs|vars|github|inputs)\.[A-Za-z0-9_.-]+',
        lambda match: repr(context[match[0]]), expression)
    expression = expression.replace('cancelled()', repr(cancelled)).replace('&&', ' and ').replace('||', ' or ')
    expression = re.sub(r'!(?!=)', 'not ', expression).strip()

    def evaluate(node):
        if isinstance(node, ast.Expression):
            return evaluate(node.body)
        if isinstance(node, ast.Constant):
            return node.value
        if isinstance(node, ast.BoolOp):
            values = [bool(evaluate(value)) for value in node.values]
            return all(values) if isinstance(node.op, ast.And) else any(values)
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.Not):
            return not evaluate(node.operand)
        if isinstance(node, ast.Compare) and len(node.ops) == 1:
            left, right = evaluate(node.left), evaluate(node.comparators[0])
            if isinstance(node.ops[0], ast.Eq):
                return left == right
            if isinstance(node.ops[0], ast.NotEq):
                return left != right
        raise AssertionError('Unsupported workflow expression; extend its behavior tests explicitly')
    return bool(evaluate(ast.parse(expression, mode='eval')))


@pytest.mark.parametrize('mode', ['fast', 'emergency'])
def test_direct_routes_skip_staging_but_reach_the_protected_production_job(mode):
    assert not runs('staging', mode=mode, staging='skipped')
    assert runs('production-gate', mode=mode, staging='skipped')
    assert runs('production', mode=mode, staging='skipped')


def test_normal_route_requires_successful_staging():
    assert runs('staging')
    assert runs('production-gate')
    assert runs('production')
    for status in ['failure', 'cancelled', 'skipped']:
        assert not runs('production-gate', staging=status)
        assert not runs('production', staging=status)


@pytest.mark.parametrize('mode', ['fast', 'emergency'])
@pytest.mark.parametrize('status', ['failure', 'cancelled', 'success'])
def test_direct_route_refuses_an_unexpected_staging_outcome(mode, status):
    assert not runs('production-gate', mode=mode, staging=status)
    assert not runs('production', mode=mode, staging=status)


@pytest.mark.parametrize('mode', ['none', '', 'unrecognized'])
def test_no_deploy_or_missing_route_never_requests_production(mode):
    assert not runs('staging', mode=mode)
    assert not runs('production-gate', mode=mode)
    assert not runs('production', mode=mode)


@pytest.mark.parametrize('mode', ['normal', 'fast', 'emergency'])
@pytest.mark.parametrize('status', ['failure', 'cancelled', 'skipped'])
def test_no_route_bypasses_a_failed_or_skipped_ci_gate(mode, status):
    for job in ['staging', 'production-gate', 'production']:
        assert not runs(job, mode=mode, gate=status, staging='skipped' if mode != 'normal' else 'success')


@pytest.mark.parametrize('mode', ['normal', 'fast', 'emergency'])
@pytest.mark.parametrize('status', ['failure', 'cancelled', 'skipped'])
def test_routing_failure_blocks_every_deployment(mode, status):
    for job in ['staging', 'production-gate', 'production']:
        assert not runs(job, mode=mode, route=status, staging='skipped' if mode != 'normal' else 'success')


@pytest.mark.parametrize('mode', ['normal', 'fast', 'emergency'])
def test_cancellation_disabled_production_and_noop_gate_are_preserved(mode):
    stage = 'success' if mode == 'normal' else 'skipped'
    assert not runs('production', mode=mode, staging=stage, cancelled=True)
    assert not runs('production', mode=mode, staging=stage, production_enabled='false')
    assert not runs('production', mode=mode, staging=stage, needed='false')
    for status in ['failure', 'cancelled', 'skipped']:
        assert not runs('production', mode=mode, staging=stage, production_gate=status)


def test_disabled_staging_cannot_let_a_normal_release_enter_production():
    assert not runs('staging', staging_enabled='false')
    assert not runs('production', staging_enabled='false', staging='skipped')
    assert runs('production', mode='fast', staging_enabled='false', staging='skipped')


def test_manual_verification_and_rollback_do_not_trigger_the_staging_deploy():
    for operation in ['verify', 'rollback']:
        assert not runs('staging', event='workflow_dispatch', operation=operation)
    assert runs('staging', event='workflow_dispatch', operation='deploy')


def test_routing_has_no_cloud_identity_and_emergency_is_the_only_manual_override():
    pipeline = workflow()
    inputs = pipeline.get('on', pipeline.get(True))['workflow_dispatch']['inputs']
    assert inputs['release_mode']['options'] == ['auto', 'emergency']
    assert inputs['release_mode']['default'] == 'auto'
    route = pipeline['jobs']['route']
    assert route['needs'] == 'gate'
    assert route['permissions'] == {'contents': 'read', 'actions': 'read'}
    assert 'environment' not in route and 'id-token' not in route['permissions']
    assert pipeline['concurrency']['cancel-in-progress'] is False


def test_production_reuses_the_approval_snapshot_and_rollback_boundary_with_fast_proofs():
    production = workflow()['jobs']['production']
    assert production['uses'] == './.github/workflows/deploy-environment.yml'
    assert production['with']['environment'] == 'production'
    assert production['with']['release_mode'] == '${{ needs.route.outputs.mode }}'
    for field in ['fast_backend_tree', 'fast_backend_digest', 'fast_site_digest']:
        assert production['with'][field] == '${{ needs.route.outputs.' + field + ' }}'
    protected = yaml.safe_load((ROOT / '.github/workflows/deploy-environment.yml').read_text())['jobs']['release']
    assert protected['environment'] == '${{ inputs.environment }}'
    env = protected['env']
    for field in ['FAST_RELEASE_BACKEND_TREE', 'FAST_RELEASE_BACKEND_DIGEST', 'FAST_RELEASE_SITE_DIGEST']:
        assert env[field] == '${{ inputs.' + field.lower().replace('fast_release_', 'fast_') + ' }}'
    names = [step.get('name', '') for step in protected['steps']]
    assert names.index('Check trusted source and protected environment before cloud authentication') < next(
        index for index, step in enumerate(protected['steps']) if 'google-github-actions/auth@' in step.get('uses', ''))
    assert names.index('Preserve rollback snapshot before deployment') < names.index(
        'Deploy or restore immutable revisions and verify release')


def test_switched_off_email_tests_neither_run_nor_block_production():
    assert not runs('email-tests')
    assert runs('production-gate')


@pytest.mark.parametrize('email', ['run', 'window'])
def test_requested_email_tests_must_pass_before_production_is_requested(email):
    assert runs('email-tests', email=email)
    assert runs('production-gate', email=email, tests='success')
    for status in ['failure', 'cancelled', 'skipped']:
        assert not runs('production-gate', email=email, tests=status)


@pytest.mark.parametrize('status', ['failure', 'cancelled', 'skipped'])
def test_an_undetermined_email_switch_never_requests_production(status):
    assert not runs('email-tests', email='run', switch=status)
    assert not runs('production-gate', switch=status)


def test_email_tests_follow_a_successful_staging_or_an_empty_release_only():
    assert runs('email-tests', email='run', mode='none', staging='skipped')
    for status in ['failure', 'cancelled', 'skipped']:
        assert not runs('email-tests', email='run', staging=status)
    for mode in ['fast', 'emergency']:
        assert not runs('email-tests', email='run', mode=mode, staging='skipped')
    assert not runs('email-tests', email='run', staging_enabled='false')
    assert not runs('email-tests', email='run', cancelled=True)


def test_email_tests_use_their_own_identity_on_staging_only_and_never_deploy():
    pipeline = workflow()
    call = pipeline['jobs']['email-tests']
    assert call['with']['environment'] == 'staging'
    switch = pipeline['jobs']['email-switch']
    assert switch['permissions'] == {'contents': 'read', 'actions': 'read', 'pull-requests': 'read'}
    assert 'environment' not in switch and switch['steps'][0]['with']['fetch-depth'] == 0  # compares main history
    choice = pipeline.get('on', pipeline.get(True))['workflow_dispatch']['inputs']['email_tests']
    assert choice['options'] == ['off', 'run', 'window'] and choice['default'] == 'off'
    jobs = yaml.safe_load((ROOT / '.github/workflows/deploy-environment.yml').read_text())['jobs']
    job = jobs['email-tests']
    assert job['environment'] == 'staging' and "inputs.environment == 'staging'" in job['if']
    assert job['concurrency'] == {'group': 'deploy-staging', 'cancel-in-progress': False}
    auth = [step for step in job['steps'] if 'google-github-actions/auth@' in step.get('uses', '')]
    assert [step['with']['service_account'] for step in auth] == ['${{ vars.EMAIL_TEST_SERVICE_ACCOUNT }}']
    # Without exec a cancellation stops at the shell and the script never cleans up.
    assert job['steps'][-1]['run'].startswith('exec .venv/bin/python scripts/staging/email_tests.py ')
    text = str(job)
    assert 'release.py' not in text and 'MAIL_ALLOWED_RECIPIENTS' not in text
    # The deploy job never runs for an email operation, so deploy credentials are never used for tests.
    for operation in ['email-tests', 'email-window']:
        assert f"inputs.operation != '{operation}'" in jobs['release']['if']


@pytest.mark.parametrize('proof', ['', 'b'*40])
def test_missing_or_stale_paypal_proof_stops_promotion(proof):
    for job in ('production-gate', 'production'):
        assert not runs(job, sandbox_sha=proof)


def test_paypal_proof_only_after_staging_release():
    workflow_call = yaml.safe_load((ROOT / '.github/workflows/deploy-environment.yml').read_text())
    job = workflow_call['jobs']['paypal-sandbox']
    assert job['needs'] == 'release' and job['environment'] == 'staging'
    assert "inputs.operation == 'deploy'" in job['if'] and "inputs.environment == 'staging'" in job['if']
    assert "needs.release.result == 'success'" in job['if']
    assert job['outputs']['sha'] == '${{ steps.proof.outputs.sha }}'
    assert workflow_call[True]['workflow_call']['outputs']['sandbox_sha']['value'] == '${{ jobs.paypal-sandbox.outputs.sha }}'
    step = job['steps'][-1]
    assert step['id'] == 'proof' and 'continue-on-error' not in step
    assert step['run'].index('paypal_sandbox.py') < step['run'].index('GITHUB_OUTPUT')
