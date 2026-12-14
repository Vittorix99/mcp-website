from domain.membership_rules import combine_membership_models
from models import Membership


def _member(identifier, **overrides):
    return Membership(id=identifier, name='Ada', surname='Rossi', email=f'{identifier}@example.test', **overrides)


def test_merge_survivor_inherits_account_when_target_is_unbound():
    merged = combine_membership_models(_member('source', uid='account-1'), _member('target'))
    assert merged.uid == 'account-1'


def test_merge_survivor_keeps_target_account():
    assert combine_membership_models(_member('source'), _member('target', uid='account-2')).uid == 'account-2'
    assert combine_membership_models(_member('source', uid='account-2'), _member('target', uid='account-2')).uid == 'account-2'


def test_merge_without_accounts_stays_unbound():
    assert combine_membership_models(_member('source'), _member('target')).uid is None
