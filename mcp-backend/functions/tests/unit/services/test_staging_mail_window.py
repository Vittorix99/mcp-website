"""Staging sends mail only inside a window the owner opened, and only a few per day."""
import importlib
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from config import staging_mail
from config.runtime_settings import load_runtime_settings
from tests.config_fixtures import cloud_environment

NOW = datetime(2026, 11, 29, 12, 0, tzinfo=timezone.utc)
OPEN = {"open_until": NOW + timedelta(hours=1)}


@pytest.mark.parametrize("state,reason", [
    (None, "mail window closed"),
    ({}, "mail window closed"),
    ({"open_until": NOW}, "mail window closed"),
    ({"open_until": NOW - timedelta(seconds=1)}, "mail window closed"),
    ({"open_until": "2027-01-01"}, "mail window closed"),
    ({"open_until": datetime(2027, 1, 1)}, "mail window closed"),
    ({"open_until": NOW + timedelta(days=30)}, "mail window longer than allowed"),
    ({**OPEN, "day": "2026-11-29", "sent": 10}, "daily mail limit reached"),
    ({**OPEN, "day": "2026-11-29", "sent": "0"}, "daily mail limit reached"),
    ({**OPEN, "day": "2026-11-29", "sent": -50}, "daily mail limit reached"),
    ({**OPEN, "day": "2026-11-29"}, "daily mail limit reached"),
])
def test_refused(state, reason):
    assert staging_mail.refusal(state, NOW) == reason


@pytest.mark.parametrize("state", [
    OPEN,
    {**OPEN, "day": "2026-11-29", "sent": 9},
    {**OPEN, "day": "2026-11-28", "sent": 10},
    # The owner's clock may be slightly ahead of the server's.
    {"open_until": NOW + staging_mail.MAX_WINDOW + timedelta(minutes=1)},
])
def test_allowed(state):
    assert staging_mail.refusal(state, NOW) is None


def staging_service(monkeypatch, claim):
    module = importlib.import_module("services.communications.mail_service")
    monkeypatch.setattr(module, "_claim_staging_mail", claim)
    service = module.build_mail_service(load_runtime_settings({
        **cloud_environment("staging"), "MAIL_MODE": "staging",
        "MAIL_ALLOWED_RECIPIENTS": "owned@staging.example.test",
        "MAILERSEND_API_KEY": "sentinel", "MAILERSEND_FROM_EMAIL": "sender@staging.example.test"}))
    sent = []

    def transport(*args, **kwargs):
        sent.append(kwargs["request"].to_email)
        return SimpleNamespace(success=True, status_code=202, payload=None, error_message=None)

    monkeypatch.setattr(module.MailerSendRoutes, "send_email", transport)

    def send(recipient="owned@staging.example.test"):
        return service.send(module.EmailMessage(to_email=recipient, subject="Test", text_content="Fixture"))

    return send, sent


def test_open_window_reaches_the_provider(monkeypatch):
    send, sent = staging_service(monkeypatch, lambda: None)
    assert send() is True
    assert sent == ["owned@staging.example.test"]


@pytest.mark.parametrize("reason", ["mail window closed", "daily mail limit reached"])
def test_refusal_never_reaches_the_provider(monkeypatch, reason):
    send, sent = staging_service(monkeypatch, lambda: reason)
    assert send() is False
    assert sent == []


def test_unreadable_window_sends_nothing(monkeypatch):
    def broken():
        raise RuntimeError("database unavailable")

    send, sent = staging_service(monkeypatch, broken)
    assert send() is False
    assert sent == []


def test_denied_recipient_uses_none_of_the_daily_mails(monkeypatch):
    send, sent = staging_service(monkeypatch, lambda: pytest.fail("A denied recipient must not be counted"))
    assert send("customer@other.example.test") is False
    assert sent == []


@pytest.mark.parametrize("recipient,allowed", [
    ("owned+staging-user-1@staging.example.test", True),
    ("other+owned@staging.example.test", False),
    ("owned+x@other.example.test", False),
    ("owned+x@staging.example.test,other@x.test", False),
])
def test_plus_addresses_of_an_allowed_mailbox(monkeypatch, recipient, allowed):
    send, sent = staging_service(monkeypatch, lambda: None)
    assert send(recipient) is allowed
    assert sent == ([recipient] if allowed else [])


def test_production_never_asks_for_a_window():
    module = importlib.import_module("services.communications.mail_service")
    service = module.build_mail_service(load_runtime_settings({
        **cloud_environment("production"), "MAIL_MODE": "live", "MAILERSEND_API_KEY": "sentinel",
        "MAILERSEND_FROM_EMAIL": "sender@example.test"}))
    assert service.claim_send is None and service.allowed_recipients is None
