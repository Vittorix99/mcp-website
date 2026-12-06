from types import SimpleNamespace

import pytest

from domain.participant_rules import run_basic_checks
from models import Event, EventPurchaseAccessType, Membership
from utils.events_utils import suggest_email_fix


@pytest.mark.parametrize("typed, expected", [
    ("mario@gmial.com", "mario@gmail.com"),
    ("Mario.Rossi@GMAIL.CON", "mario.rossi@gmail.com"),
    ("a@hotmial.it", "a@hotmail.it"),
    ("a@libero.con", "a@libero.it"),
    ("a@outlok.com", "a@outlook.com"),
    ("a@yaho.com", "a@yahoo.com"),
    ("a@iclod.com", "a@icloud.com"),
])
def test_suggest_email_fix_corrects_known_typos(typed, expected):
    assert suggest_email_fix(typed) == expected


@pytest.mark.parametrize("email", [
    "mario@gmail.com",
    "mario@mail.com",          # real provider one letter away from gmail.com
    "mario@azienda-vera.it",
    "mario@studio.legale.it",
    "",
    "not-an-email",
])
def test_suggest_email_fix_leaves_valid_or_unknown_domains_alone(email):
    assert suggest_email_fix(email) is None


class _NoParticipants:
    def any_with_contacts(self, *_args):
        return False


class _NoMembers:
    def find_by_email(self, _email):
        return None


def _person(email):
    return SimpleNamespace(name="Mario", surname="Rossi", email=email, phone="+390000000000", birthdate="01-01-1990")


def _check(email):
    return run_basic_checks(
        "evt-1",
        [_person(email)],
        Event(title="Test", date="13-02-2026"),
        participant_repository=_NoParticipants(),
        membership_repository=_NoMembers(),
    )


def test_run_basic_checks_rejects_email_with_typo_and_suggests_fix():
    result = _check("mario@gmial.com")

    assert result.errors == ["L'email mario@gmial.com sembra contenere un refuso: intendevi mario@gmail.com?"]


def test_run_basic_checks_accepts_correct_email():
    assert _check("mario@gmail.com").errors == []


class _MembersByBirthdate:
    def __init__(self, *members):
        self.members = members

    def find_by_email(self, email):
        return next((m for m in self.members if m.email == email), None)

    def list_by_birthdate(self, birthdate):
        return [m for m in self.members if m.birthdate == birthdate]


def _check_identity(members, mode, email="nuova@example.com", name="Mario", surname="Rossi"):
    person = SimpleNamespace(name=name, surname=surname, email=email, phone="+390000000000", birthdate="01-01-1990")
    return run_basic_checks(
        "evt-1",
        [person],
        Event(title="Test", date="13-02-2026", purchase_mode=mode),
        participant_repository=_NoParticipants(),
        membership_repository=_MembersByBirthdate(*members),
    )


def _member(**overrides):
    data = {"id": "mem-1", "name": "Mario", "surname": "Rossi", "email": "vecchia@example.com",
            "birthdate": "01-01-1990"}
    data.update(overrides)
    return Membership(**data)


_ALREADY_MEMBER = "Risulti già tesserato: per acquistare questo biglietto usa l'email della tua tessera."


@pytest.mark.parametrize("mode", [EventPurchaseAccessType.ONLY_MEMBERS,
                                  EventPurchaseAccessType.ONLY_ALREADY_REGISTERED_MEMBERS])
def test_member_with_another_email_is_told_to_use_the_card_email(mode):
    result = _check_identity([_member(name="MÀRIO ", surname="rossi")], mode)

    assert _ALREADY_MEMBER in result.errors
    assert "vecchia@example.com" not in str(result.errors), "The member's email must not be disclosed"


def test_identity_check_does_not_apply_when_no_card_is_involved():
    assert _check_identity([_member()], EventPurchaseAccessType.PUBLIC).errors == []


@pytest.mark.parametrize("member", [
    _member(name="Luigi"),
    _member(surname="Bianchi"),
    _member(birthdate="02-02-1991"),
])
def test_identity_check_ignores_other_people(member):
    assert _ALREADY_MEMBER not in _check_identity([member], EventPurchaseAccessType.ONLY_MEMBERS).errors


def test_identity_check_ignores_a_buyer_who_uses_the_card_email():
    result = _check_identity([_member()], EventPurchaseAccessType.ONLY_MEMBERS, email="vecchia@example.com")

    assert _ALREADY_MEMBER not in result.errors
