from domain.membership_rules import combine_membership_models
from models import Membership


def _member(identifier, **overrides):
    overrides.setdefault('email', f'{identifier}@example.test')
    return Membership(id=identifier, name='Ada', surname='Rossi', **overrides)


def test_merge_survivor_inherits_account_when_target_is_unbound_and_email_matches():
    source = _member('source', uid='account-1')
    target = _member('target', email=' Source@Example.test ')
    assert combine_membership_models(source, target).uid == 'account-1'


def test_merge_survivor_with_other_email_stays_unbound():
    merged = combine_membership_models(_member('source', uid='account-1'), _member('target'))
    assert merged.email == 'target@example.test'
    assert merged.uid is None


def test_merge_unbound_target_without_email_inherits_source_email_and_account():
    merged = combine_membership_models(_member('source', uid='account-1'), _member('target', email=None))
    assert (merged.email, merged.uid) == ('source@example.test', 'account-1')


def test_merge_survivor_keeps_target_account():
    assert combine_membership_models(_member('source'), _member('target', uid='account-2')).uid == 'account-2'
    assert combine_membership_models(_member('source', uid='account-2'), _member('target', uid='account-2')).uid == 'account-2'


def test_merge_without_accounts_stays_unbound():
    assert combine_membership_models(_member('source'), _member('target')).uid is None
