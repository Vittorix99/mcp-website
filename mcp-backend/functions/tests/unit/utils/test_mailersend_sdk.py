"""The MailerSend factories resolve the installed SDK on use, and the offline stand-in without it."""
import sys

from clients import _mailersend_sdk, _mailersend_stub


def test_factories_use_the_installed_sdk(monkeypatch):
    class Sdk:
        EmailBuilder = type("EmailBuilder", (), {})

        class MailerSendClient:
            def __init__(self, api_key, **options):
                self.received = (api_key, options)

    monkeypatch.setitem(sys.modules, "mailersend", Sdk)

    assert type(_mailersend_sdk.EmailBuilder()) is Sdk.EmailBuilder
    client = _mailersend_sdk.MailerSendClient("synthetic-key", timeout=2, max_retries=0)
    assert client.received == ("synthetic-key", {"timeout": 2, "max_retries": 0})


def test_factories_fall_back_to_the_stub_without_the_sdk(monkeypatch):
    monkeypatch.setitem(sys.modules, "mailersend", None)  # makes `import mailersend` raise ImportError

    assert type(_mailersend_sdk.EmailBuilder()) is _mailersend_stub.EmailBuilder
    client = _mailersend_sdk.MailerSendClient("synthetic-key", max_retries=0)
    assert type(client) is _mailersend_stub.MailerSendClient
