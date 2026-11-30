"""What the buyer actually reads: ticket email, plain text and both PDF layouts, built from real service payloads."""
import pytest
import reportlab.platypus

from models import Event, EventParticipant, EventPurchaseAccessType
from services.events.ticket_service import LOCATION_TO_FOLLOW, TicketService
from utils import pdf_template
from utils.templates_mail import get_ticket_email_template, get_ticket_email_text


def _payloads(**event):
    data = dict(id="e1", title="Evento inventato", date="01-01-2027", start_time="23:00", end_time="05:00",
                location_hint="Zona di prova", purchase_mode=EventPurchaseAccessType.ONLY_MEMBERS)
    person = EventParticipant(id="p1", name="Mario", surname="Prova", email="scenario@example.com", price=10.0)
    return TicketService._participant_payload(person), TicketService._event_payload(Event(**{**data, **event}))


def _public_table(monkeypatch, ticket, event):
    rows = []
    real = reportlab.platypus.Table
    monkeypatch.setattr(reportlab.platypus, "Table", lambda data, **kw: rows.extend(data) or real(data, **kw))
    monkeypatch.setattr(pdf_template, "download_image_from_firebase",
                        lambda path: str(pdf_template._ASSETS_DIR / "logo_white.png"))
    assert pdf_template.generate_ticket_pdf_reportlab(ticket, event, "logo.png").getvalue().startswith(b"%PDF")
    return dict(row for row in rows if row[0])


def test_every_ticket_shows_the_event_location(monkeypatch):
    ticket, event = _payloads()
    member_pdf = pdf_template.generate_member_ticket_pdf_html(ticket, event, "logo.png")
    for text in (member_pdf, get_ticket_email_text(ticket, event), get_ticket_email_template(ticket, event)):
        assert "Zona di prova" in text and "Mario" in text and "None" not in text


def test_public_ticket_pdf_shows_the_participant_data(monkeypatch):
    ticket, event = _payloads(purchase_mode=EventPurchaseAccessType.PUBLIC)
    table = _public_table(monkeypatch, ticket, event)
    assert table["Name"] == "Mario Prova" and table["Location"] == "Zona di prova"
    assert table["Time"] == "23:00 - 05:00" and table["Price"] == "10.00 EUR"
    assert "None" not in " ".join(map(str, table.values()))


@pytest.mark.parametrize("hint", [None, "", "  "])
def test_missing_event_details_are_never_printed_as_none(monkeypatch, hint):
    ticket, event = _payloads(location_hint=hint, start_time=None, end_time=None)
    for text in (pdf_template.generate_member_ticket_pdf_html(ticket, event, "logo.png"),
                 get_ticket_email_text(ticket, event), get_ticket_email_template(ticket, event)):
        assert LOCATION_TO_FOLLOW in text and "None" not in text
    assert "None" not in " ".join(map(str, _public_table(monkeypatch, ticket, event).values()))
