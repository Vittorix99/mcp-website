import pytest

from domain.membership_rules import combine_membership_models, merge_preview
from errors.service_errors import ValidationError
from models import Membership


def _member(identifier, **overrides):
    overrides.setdefault('email', f'{identifier}@example.test')
    return Membership(id=identifier, name='Ada', surname='Rossi', **overrides)


def test_merge_survivor_inherits_account_when_target_is_unbound_and_email_matches():
    source = _member('source', uid='account-1')
    target = _member('target', email=' Source@Example.test ')
    assert combine_membership_models(source, target).uid == 'account-1'


def test_merge_survivor_with_other_email_follows_the_source_account():
    # L'account si ricollega per email: con un solo account l'email finale e' quella dell'account.
    merged = combine_membership_models(_member('source', uid='account-1'), _member('target'))
    assert (merged.email, merged.uid) == ('source@example.test', 'account-1')


def test_merge_survivor_keeps_target_email_when_target_has_the_account():
    merged = combine_membership_models(_member('source'), _member('target', uid='account-2'))
    assert (merged.email, merged.uid) == ('target@example.test', 'account-2')


def test_merge_unbound_target_without_email_inherits_source_email_and_account():
    merged = combine_membership_models(_member('source', uid='account-1'), _member('target', email=None))
    assert (merged.email, merged.uid) == ('source@example.test', 'account-1')


def test_merge_survivor_keeps_target_account():
    assert combine_membership_models(_member('source'), _member('target', uid='account-2')).uid == 'account-2'
    assert combine_membership_models(_member('source', uid='account-2'), _member('target', uid='account-2')).uid == 'account-2'


def test_merge_without_accounts_stays_unbound():
    assert combine_membership_models(_member('source'), _member('target')).uid is None


def test_choices_pick_fields_from_either_side():
    source = _member('source', phone='111', birthdate='01-01-1990')
    target = _member('target', phone='222', birthdate='02-02-1991')
    merged = combine_membership_models(source, target, {'phone': 'source', 'birthdate': 'target', 'name': 'source'})
    assert (merged.phone, merged.birthdate, merged.name) == ('111', '02-02-1991', 'Ada')


def test_choice_with_empty_value_falls_back_to_the_other_side():
    merged = combine_membership_models(_member('source', phone=None), _member('target', phone='222'), {'phone': 'source'})
    assert merged.phone == '222'


def test_email_choice_is_free_without_accounts():
    merged = combine_membership_models(_member('source'), _member('target'), {'email': 'source'})
    assert merged.email == 'source@example.test'


def test_email_choice_against_the_account_is_rejected():
    with pytest.raises(ValidationError):
        combine_membership_models(_member('source', uid='account-1'), _member('target'), {'email': 'target'})


@pytest.mark.parametrize('choices', [{'uid': 'source'}, {'phone': 'both'}, {'phone': None}])
def test_invalid_choices_are_rejected(choices):
    with pytest.raises(ValidationError):
        combine_membership_models(_member('source'), _member('target'), choices)


def test_merge_keeps_target_wallet_reference():
    merged = combine_membership_models(
        _member('source', wallet_pass_id='src-pass', wallet_url='u1'),
        _member('target', wallet_pass_id='tgt-pass', wallet_url='u2'))
    assert (merged.wallet_pass_id, merged.wallet_url) == ('tgt-pass', 'u2')


def test_merge_preview_reports_lock_and_block():
    free = merge_preview(_member('source'), _member('target'))
    assert (free['email_locked'], free['blocked']) == (None, False)
    assert free['source']['email'] == 'source@example.test'
    assert merge_preview(_member('source', uid='a'), _member('target'))['email_locked'] == 'source'
    assert merge_preview(_member('source'), _member('target', uid='b'))['email_locked'] == 'target'
    assert merge_preview(_member('source', uid='a'), _member('target', uid='b'))['blocked'] is True


def test_same_account_on_both_sides_keeps_the_target_email():
    merged = combine_membership_models(_member('source', uid='account-1'), _member('target', uid='account-1'))
    assert merged.email == 'target@example.test'
    with pytest.raises(ValidationError):
        combine_membership_models(_member('source', uid='account-1'), _member('target', uid='account-1'), {'email': 'source'})
    assert merge_preview(_member('source', uid='account-1'), _member('target', uid='account-1'))['email_locked'] == 'target'
