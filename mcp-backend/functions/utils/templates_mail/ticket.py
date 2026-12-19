from dto.templates import TicketEmailPayload
from services.templates import render_template

from .assets import resolve_instagram_url, resolve_logo_url
from .nominal import MEMBERS_ONLY_NOTICE, NOMINAL_NOTICE, is_members_only, time_range


def _price(ticket_data, event_data):
    """Public tickets state what was paid; member ones never did."""
    price = ticket_data.get("price")
    if is_members_only(event_data.get("type")) or not isinstance(price, (int, float)):
        return None
    return f"{price:.2f} EUR"


def get_ticket_email_template(ticket_data, event_data):
    """Generates an HTML email for ticket confirmation."""

    payload = TicketEmailPayload(
        logo_url=resolve_logo_url(),
        instagram_url=resolve_instagram_url(),
        event_title=event_data.get("title", ""),
        event_date=event_data.get("date", ""),
        start_time=event_data.get("startTime", ""),
        end_time=event_data.get("endTime", ""),
        location=event_data.get("location", ""),
        participant_name=ticket_data.get("name", ""),
        participant_surname=ticket_data.get("surname", ""),
        membership_id=ticket_data.get("membershipId") or None,
        price=_price(ticket_data, event_data),
        members_only=is_members_only(event_data.get("type")),
        is_community_event=event_data.get("type") in ["community", "custom_ep12"],
    )
    return render_template("emails/ticket.html", payload)


def get_ticket_email_text(ticket_data, event_data):
    name = ticket_data.get("name", "")
    surname = ticket_data.get("surname", "")
    event_title = event_data.get("title")
    date = event_data.get("date")
    time = time_range(event_data.get("startTime"), event_data.get("endTime"))
    location = event_data.get("location") or ""
    membership_id = ticket_data.get("membershipId")

    membership_line = f"Membership ID: {membership_id}\n" if membership_id else ""
    price = _price(ticket_data, event_data)
    price_line = f"Prezzo: {price}\n" if price else ""
    members_line = f"{MEMBERS_ONLY_NOTICE}\n" if is_members_only(event_data.get("type")) else ""

    return f"""
Grazie per la tua partecipazione, {name}!

Evento: {event_title}
Data: {date}
Orario: {time}
Location: {location}

Partecipazione:
Nome: {name} {surname}
{membership_line}{price_line}
{NOMINAL_NOTICE}
{members_line}
Ci vediamo lì!
""".strip()
