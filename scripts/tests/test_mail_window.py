from datetime import datetime, timedelta, timezone
import importlib.util
from pathlib import Path

import pytest

_spec = importlib.util.spec_from_file_location(
    'mail_window', Path(__file__).resolve().parents[1] / 'staging/mail_window.py')
mail_window = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(mail_window)

NOW = datetime(2026, 11, 29, 12, 0, tzinfo=timezone.utc)


class Document:
    def __init__(self, data=None):
        self.data = data

    def set(self, values, merge=False):
        assert merge, 'Overwriting the document would reset the daily counter'
        self.data = {**(self.data or {}), **values}

    def get(self):
        return type('Snapshot', (), {'to_dict': lambda _: self.data})()


def test_status_of_a_new_project_is_closed():
    assert mail_window.apply('status', Document(), NOW) == (
        'Staging mail: CLOSED (mail window closed). Sent today (UTC): 0/10.')


def test_open_then_close_keeps_the_daily_counter():
    document = Document({'day': '2026-11-29', 'sent': 4})
    assert mail_window.apply('open', document, NOW) == 'Staging mail: OPEN until 14:00 UTC. Sent today (UTC): 4/10.'
    assert document.data['open_until'] == NOW + timedelta(hours=2)
    assert 'CLOSED' in mail_window.apply('close', document, NOW)
    assert document.data['sent'] == 4


@pytest.mark.parametrize('minutes', [0, -1, 121])
def test_window_cannot_exceed_two_hours(minutes):
    document = Document()
    with pytest.raises(ValueError):
        mail_window.apply('open', document, NOW, minutes)
    assert document.data is None


def test_only_staging_is_addressed_and_emulator_is_refused():
    assert mail_window.PROJECT == 'mcp-website-dev-39539'
    with pytest.raises(ValueError):
        mail_window.staging_document({'FIRESTORE_EMULATOR_HOST': '127.0.0.1:8080'})
