import logging
from datetime import datetime
from typing import Optional

from domain.delivery_rules import OMAGGIO, DeliveryMode, DeliveryOutcome
from interfaces.repositories import ParticipantRepositoryProtocol
from models import Event, EventParticipant
from repositories.event_location_repository import EventLocationRepository
from services.communications.mail_service import EmailMessage, MailService
from services.events.delivery import deliver_once
from services.events.ticket_service import LOCATION_TO_FOLLOW
from utils.templates_mail import get_omaggio_email_template, get_omaggio_email_text
from utils.templates_mail.nominal import is_members_only


class OmaggioEmailService:
    """Builds and delivers the invitation of one omaggio, for the endpoint and for the bulk job."""

    def __init__(
        self,
        participant_repository: ParticipantRepositoryProtocol,
        location_repository: EventLocationRepository,
        mail_service_instance: MailService,
    ) -> None:
        self.logger = logging.getLogger("OmaggioEmailService")
        self.participant_repository = participant_repository
        self.location_repository = location_repository
        self.mail_service = mail_service_instance

    def deliver(
        self,
        event_id: str,
        event_model: Event,
        participant: EventParticipant,
        entry_time: Optional[str],
        *,
        mode: DeliveryMode,
        requested_at: Optional[datetime] = None,
        deadline: Optional[float] = None,
        attempts: int = 1,
    ) -> DeliveryOutcome:
        return deliver_once(
            self._build_message(event_model, participant, entry_time),
            kind=OMAGGIO,
            event_id=event_id,
            participant_id=participant.id,
            repository=self.participant_repository,
            mail=self.mail_service,
            mode=mode,
            record_sent=lambda: self.participant_repository.mark_omaggio_email_sent(event_id, participant.id),
            requested_at=requested_at,
            deadline=deadline,
            attempts=attempts,
        )

    def _build_message(self, event_model: Event, participant: EventParticipant,
                       entry_time: Optional[str]) -> EmailMessage:
        location = self.location_repository.get(event_model.id or "")
        location_label = None
        location_address = None
        location_url = None
        if location and location.published:
            location_label = location.label or None
            location_address = location.address or None
            location_url = location.maps_url or None

        name = f"{participant.name or ''} {participant.surname or ''}".strip() or "Ospite"
        details = dict(
            participant_name=name,
            event_title=event_model.title or "",
            event_date=event_model.date or "",
            # Without any place to show, say that it will follow.
            event_location=(event_model.location_hint or "").strip()
            or ("" if location_label or location_address else LOCATION_TO_FOLLOW),
            entry_time=entry_time,
            location_label=location_label,
            location_address=location_address,
            location_url=location_url,
            start_time=event_model.start_time or "",
            end_time=event_model.end_time or "",
            membership_id=participant.membership_id,
            members_only=is_members_only(event_model.purchase_mode.value if event_model.purchase_mode else None),
        )
        html_content = get_omaggio_email_template(**details)
        text_content = get_omaggio_email_text(**details)
        subject = f"Il tuo invito – {event_model.title}"
        return EmailMessage(
            to_email=participant.email,
            subject=subject,
            text_content=text_content,
            html_content=html_content,
            category="omaggio",
        )
