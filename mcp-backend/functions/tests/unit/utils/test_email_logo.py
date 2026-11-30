from types import SimpleNamespace

from dto.event_api import CreateEventRequestDTO, UpdateEventRequestDTO
from services.communications.newsletter_service import NewsletterService
from utils.templates_mail.assets import resolve_logo_url


def test_email_header_uses_the_logo_with_its_own_background(monkeypatch):
    # A configured black logo must not override it: it disappears on the dark email header.
    monkeypatch.setenv("MAILERSEND_LOGO_URL", "https://example.invalid/logonew.png")
    url = resolve_logo_url()
    assert url.startswith("https://firebasestorage.googleapis.com/v0/b/") and "logos%2Femail-logo-ink.png" in url


def test_newsletter_welcome_uses_the_same_header_logo():
    sent = []
    service = NewsletterService.__new__(NewsletterService)
    service.mail_service = SimpleNamespace(send=lambda message: sent.append(message) or True)
    service._send_welcome_email("scenario@example.com")
    assert "logos%2Femail-logo-ink.png" in sent[0].html_content and "logonew" not in sent[0].html_content


def test_empty_capacity_from_the_admin_form_means_no_capacity():
    created = CreateEventRequestDTO.model_validate(dict(title="Evento", locationHint="Zona", date="01-01-2027",
                                                        startTime="23:00", maxParticipants=""))
    assert created.max_participants is None
    cleared = UpdateEventRequestDTO.model_validate(dict(id="e1", maxParticipants=""))
    assert cleared.changes() == {"max_participants": None}
