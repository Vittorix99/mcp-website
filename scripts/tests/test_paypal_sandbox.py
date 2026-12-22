"""Offline negative cases for the protected staging checkout."""
import pytest
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "staging"))
import paypal_sandbox as proof


@pytest.mark.parametrize('bad', [None, 'GITHUB_REF', 'GITHUB_REPOSITORY', 'GITHUB_SHA',
                                 'RELEASE_ENVIRONMENT', 'FIRESTORE_EMULATOR_HOST', 'SITE_DIGEST',
                                 'BACKEND_DIGEST', 'site_tree', 'backend_tree', 'project_id', 'environment'])
def test_proof_pinned_to_staging_checkout(monkeypatch, bad):
    sha = 'a' * 40
    env = dict(GITHUB_REPOSITORY=proof.release.REPOSITORY, GITHUB_REF='refs/heads/main',
               RELEASE_ENVIRONMENT='staging', GITHUB_SHA=sha, SITE_DIGEST='b'*64, BACKEND_DIGEST='c'*64)
    monkeypatch.setattr(proof.release, 'command', lambda args: sha)
    monkeypatch.setattr(proof.release, 'component_trees', lambda commit: ('d'*40, 'e'*64))

    def get(method, url, expected):
        backend = 'cloudfunctions.net' in url
        result = dict(status='ok', environment='staging', project_id=proof.PROJECT,
                      configuration_digest=('c' if backend else 'b')*64)
        result.update(dict(backend_tree='d'*40) if backend else dict(site_tree='e'*64))
        if bad in result:
            result[bad] = 'wrong'
        return result

    monkeypatch.setattr(proof, 'request', get)
    if bad is None:
        proof.staging_identity(env)
    else:
        env[bad] = '1'*64
        with pytest.raises(proof.ProofError):
            proof.staging_identity(env)


@pytest.mark.parametrize('invalid', ['duplicate', 'missing', 'refund', 'authorization', 'pending',
                                     'nonfinal', 'amount', 'currency', 'event', 'order', 'id'])
def test_ambiguous_paypal_result_cannot_pass(invalid):
    capture = dict(id='capture', status='COMPLETED', final_capture=True, amount=proof.AMOUNT.copy())
    payments = dict(captures=[capture])
    unit = dict(reference_id='event', payments=payments)
    order = dict(id='order', status='COMPLETED', intent='CAPTURE', purchase_units=[unit])
    assert proof.verify_capture(order, 'order', 'event', 'COMPLETED') == 'capture'
    {
        'duplicate': lambda: payments['captures'].append(capture),
        'missing': lambda: payments.clear(),
        'refund': lambda: payments.update(refunds=[{}]),
        'authorization': lambda: payments.update(authorizations=[{}]),
        'pending': lambda: capture.update(status='PENDING'),
        'nonfinal': lambda: capture.update(final_capture=False),
        'amount': lambda: capture['amount'].update(value='1.00'),
        'currency': lambda: capture['amount'].update(currency_code='USD'),
        'event': lambda: unit.update(reference_id='other'),
        'order': lambda: order.update(id='other'),
        'id': lambda: capture.pop('id'),
    }[invalid]()
    with pytest.raises(proof.ProofError):
        proof.verify_capture(order, 'order', 'event', 'COMPLETED')


@pytest.mark.parametrize('state, purchases, people', [('capturing', {}, []), ('released', {'p': {}}, []),
                                                     ('released', {}, [{}])])
def test_decline_cannot_leave_seats_or_tickets(state, purchases, people):
    with pytest.raises(proof.ProofError):
        proof.verify_records(dict(captured=False), dict(orderId='order', count=1, state=state),
                             purchases, people, 'order', 'capture', 'email', 'DECLINED', None)
