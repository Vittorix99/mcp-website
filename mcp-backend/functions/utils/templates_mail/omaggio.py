from typing import Optional

from dto.templates import OmaggioEmailPayload
from services.templates import render_template

from .assets import resolve_instagram_url, resolve_logo_url
from .nominal import MEMBERS_ONLY_NOTICE, NOMINAL_NOTICE, time_range


def get_omaggio_email_template(
    participant_name: str,
    event_title: str,
    event_date: str,
    event_location: str,
    entry_time: Optional[str] = None,
    location_label: Optional[str] = None,
    location_address: Optional[str] = None,
    location_url: Optional[str] = None,
    start_time: str = "",
    end_time: str = "",
    membership_id: Optional[str] = None,
    members_only: bool = False,
) -> str:
    payload = OmaggioEmailPayload(
        logo_url=resolve_logo_url(),
        instagram_url=resolve_instagram_url(),
        participant_name=participant_name,
        event_title=event_title,
        event_date=event_date,
        event_location=event_location,
        entry_time=entry_time,
        location_label=location_label,
        location_address=location_address,
        location_url=location_url,
        start_time=start_time,
        end_time=end_time,
        membership_id=membership_id,
        members_only=members_only,
    )
    return render_template("emails/omaggio.html", payload)


def get_omaggio_email_text(
    participant_name: str,
    event_title: str,
    event_date: str,
    event_location: str,
    entry_time: Optional[str] = None,
    location_label: Optional[str] = None,
    location_address: Optional[str] = None,
    location_url: Optional[str] = None,
    start_time: str = "",
    end_time: str = "",
    membership_id: Optional[str] = None,
    members_only: bool = False,
) -> str:
    venue = location_label or event_location
    text = f"""Ciao {participant_name},

sei stato invitato come nostro ospite speciale all'evento "{event_title}".

Nominativo: {participant_name}
Data: {event_date}
"""
    if time_range(start_time, end_time):
        text += f"Orario: {time_range(start_time, end_time)}\n"
    if membership_id:
        text += f"Membership ID: {membership_id}\n"
    if venue:
        text += f"Luogo: {venue}\n"
    if location_address:
        text += f"Indirizzo: {location_address}\n"
    if entry_time:
        text += f"Orario di entrata: entro le {entry_time}\n"
    if location_url:
        text += f"\nApri in Google Maps: {location_url}\n"

    text += f"\n{NOMINAL_NOTICE}\n"
    if members_only:
        text += f"{MEMBERS_ONLY_NOTICE}\n"
    text += "\nTi aspettiamo!\n\nMusic Connecting People"
    return text
