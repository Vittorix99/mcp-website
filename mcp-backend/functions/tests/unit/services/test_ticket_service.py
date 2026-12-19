import pytest

from models import Event, EventParticipant
from services.events.ticket_service import TicketService


class _DummyEventRepo:
    def __init__(self, model=None):
        self.model = model

    def get_model(self, event_id):
        return self.model


class _DummyParticipantRepo:
    def __init__(self):
        self.updated = []

    def claim_delivery(self, event_id, participant_id, kind, *, mode, requested_at=None):
        return None

    def settle_delivery(self, event_id, participant_id, kind, outcome):
        pass

    def mark_ticket_sent(self, event_id, participant_id):
        self.updated.append((event_id, participant_id))


class _DummyMessageRepo:
    def __init__(self):
        self.created = []

    def create_from_model(self, message):
        self.created.append(message)
        return "message-1"


def _make_service():
    service = TicketService(
        event_repository=_DummyEventRepo(),
        participant_repository=_DummyParticipantRepo(),
        message_repository=_DummyMessageRepo(),
    )
    return service


def _participant(event_id="evt-1", email="mario@example.com"):
    return EventParticipant(
        event_id=event_id,
        name="Mario",
        surname="Rossi",
        email=email,
        phone="+390000000000",
        birthdate="01-01-1990",
    )


def test_process_new_ticket_missing_event_id():
    """Returns error when participant has no event_id."""
    service = _make_service()
    participant = _participant(event_id="")
    result = service.process_new_ticket("part-1", participant)
    assert result["success"] is False
    assert "Missing event_id" in result["error"]


def test_process_new_ticket_event_not_found():
    """Returns error when event does not exist."""
    service = _make_service()
    service.event_repository = _DummyEventRepo(model=None)
    result = service.process_new_ticket("part-1", _participant())
    assert result["success"] is False
    assert "not found" in result["error"]


def test_process_new_ticket_missing_email():
    """Returns error when participant email is missing."""
    service = _make_service()
    service.event_repository = _DummyEventRepo(model=Event(title="Test", date="13-02-2026"))
    result = service.process_new_ticket("part-1", _participant(email=""), send=True)
    assert result["success"] is False
    assert "Missing participant email" in result["error"]


def test_process_new_ticket_send_failure(monkeypatch):
    """Returns error when mail send fails."""
    service = _make_service()
    service.event_repository = _DummyEventRepo(model=Event(title="Test", date="13-02-2026", start_time="20:00", end_time="23:00"))
    monkeypatch.setattr("services.events.ticket_service.mail_service.send", lambda *args, **kwargs: False)
    result = service.process_new_ticket("part-1", _participant(), send=True)
    assert result["success"] is False
    assert "Failed to send email" in result["error"]


def test_process_new_ticket_happy_path(monkeypatch):
    """Sends ticket and updates participant."""
    service = _make_service()
    service.event_repository = _DummyEventRepo(model=Event(title="Test", date="13-02-2026", start_time="20:00", end_time="23:00"))
    monkeypatch.setattr("services.events.ticket_service.mail_service.send", lambda *args, **kwargs: True)
    result = service.process_new_ticket("part-1", _participant(), send=True)
    assert result["success"] is True
    assert service.participant_repository.updated


def test_the_ticket_email_has_no_attachment_or_link(monkeypatch):
    service = _make_service()
    service.event_repository = _DummyEventRepo(model=Event(title="MCP Spring 2026!", date="13-02-2026"))
    captured = {}
    monkeypatch.setattr("services.events.ticket_service.mail_service.send",
                        lambda message: captured.setdefault("message", message) is message)
    assert service.process_new_ticket("part-1", _participant(), send=True)["success"] is True
    message = captured["message"]
    assert message.attachment is None and ".pdf" not in message.html_content + message.text_content


def test_process_new_ticket_no_send():
    """With sending disabled there is nothing left to do, and nothing is written."""
    service = _make_service()
    service.event_repository = _DummyEventRepo(model=Event(title="Test", date="13-02-2026"))
    assert service.process_new_ticket("part-1", _participant(), send=False) == {"success": True}
    assert service.participant_repository.updated == []


def test_log_failed_ticket_email(caplog):
    """Logs failed ticket email to contact_message and to an error log the alert can match."""
    service = _make_service()
    with caplog.at_level("INFO", logger="TicketService"):
        service.log_failed_ticket_email("part-1", _participant(), "boom")
    assert len(service.message_repository.created) == 1
    # Production drops records below WARNING; this one feeds the ticket email alert.
    assert [(record.levelname, record.getMessage()) for record in caplog.records] == [
        ("ERROR", "Ticket email failure logged for part-1")]
