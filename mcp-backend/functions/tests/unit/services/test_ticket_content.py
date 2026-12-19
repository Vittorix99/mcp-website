"""What the buyer actually reads: ticket and omaggio emails, from real service payloads. No PDF any more."""
import pytest

from models import Event, EventParticipant, EventPurchaseAccessType
from services.events.ticket_service import LOCATION_TO_FOLLOW, TicketService
from utils.templates_mail import (get_omaggio_email_template, get_omaggio_email_text, get_ticket_email_template,
                                  get_ticket_email_text)

NOTICE = "valido solo per la persona registrata"


def _payloads(**event):
    data = dict(id="e1", title="Evento inventato", date="01-01-2027", start_time="23:00", end_time="05:00",
                location_hint="Zona di prova", purchase_mode=EventPurchaseAccessType.ONLY_MEMBERS)
    person = EventParticipant(id="p1", name="Mario", surname="Prova", email="scenario@example.com", price=10.0,
                              membership_id="MCP-1")
    return TicketService._participant_payload(person), TicketService._event_payload(Event(**{**data, **event}))


def _emails(ticket, event):
    return get_ticket_email_text(ticket, event), get_ticket_email_template(ticket, event)


@pytest.mark.parametrize("mode", [EventPurchaseAccessType.ONLY_MEMBERS, EventPurchaseAccessType.PUBLIC])
def test_the_email_carries_the_whole_ticket(mode):
    for text in _emails(*_payloads(purchase_mode=mode)):
        for expected in ("Evento inventato", "01-01-2027", "23:00", "05:00", "Zona di prova", "Mario", "Prova",
                         "MCP-1", NOTICE, "nominale"):
            assert expected in text
        assert ("10.00 EUR" in text) is (mode is EventPurchaseAccessType.PUBLIC)
        assert ("riservato ai soci" in text) is (mode is EventPurchaseAccessType.ONLY_MEMBERS)
        assert not any(word in text for word in ("PDF", "allegat", "Scarica", "None"))


@pytest.mark.parametrize("hint", [None, "", "  "])
def test_missing_event_details_are_never_printed_as_none(hint):
    for text in _emails(*_payloads(location_hint=hint, start_time=None, end_time=None)):
        assert LOCATION_TO_FOLLOW in text and "None" not in text


def test_omaggio_email_carries_the_whole_ticket():
    details = dict(participant_name="Mario Prova", event_title="Evento inventato", event_date="01-01-2027",
                   event_location="Zona di prova", start_time="23:00", end_time="05:00", membership_id="MCP-1",
                   members_only=True)
    for text in (get_omaggio_email_text(**details), get_omaggio_email_template(**details)):
        for expected in (*(v for v in details.values() if isinstance(v, str)), NOTICE, "riservato ai soci"):
            assert expected in text
        assert not any(word in text for word in ("PDF", "allegat", "Scarica", "None"))
