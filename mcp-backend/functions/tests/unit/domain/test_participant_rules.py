from types import SimpleNamespace

import pytest

from domain.participant_rules import run_basic_checks
from models import Event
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
