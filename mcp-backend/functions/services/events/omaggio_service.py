import logging
from datetime import datetime
from typing import Optional

from domain.delivery_rules import OMAGGIO, DeliveryMode, DeliveryOutcome
from interfaces.repositories import ParticipantRepositoryProtocol
from interfaces.services import TicketServiceProtocol
from models import Event, EventParticipant
from repositories.event_location_repository import EventLocationRepository
from services.communications.mail_service import EmailAttachment, EmailMessage, MailService
from services.events.delivery import deliver_once
from utils.safe_logging import redact_sensitive
from utils.templates_mail import get_omaggio_email_template, get_omaggio_email_text


class OmaggioEmailService:
    """Builds and delivers the invitation of one omaggio, for the endpoint and for the bulk job."""

    def __init__(
        self,
        participant_repository: ParticipantRepositoryProtocol,
        location_repository: EventLocationRepository,
        ticket_service: TicketServiceProtocol,
        mail_service_instance: MailService,
    ) -> None:
        self.logger = logging.getLogger("OmaggioEmailService")
        self.participant_repository = participant_repository
        self.location_repository = location_repository
        self.ticket_service = ticket_service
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

        pdf_attachment = None
        try:
            event_payload = self.ticket_service._event_payload(event_model)
            ticket_doc = self.ticket_service.create_ticket_document(participant, event_payload)
            if ticket_doc.buffer:
                filename = self.ticket_service._build_attachment_filename(event_model.title)
                pdf_attachment = EmailAttachment(
                    content=ticket_doc.buffer.getvalue(),
                    filename=filename,
                )
        except Exception as exc:
            self.logger.warning("PDF generation failed for omaggio %s: %s", participant.id,
                                redact_sensitive(str(exc)))

        name = f"{participant.name or ''} {participant.surname or ''}".strip() or "Ospite"
        html_content = get_omaggio_email_template(
            participant_name=name,
            event_title=event_model.title or "",
            event_date=event_model.date or "",
            event_location=event_model.location_hint or "",
            entry_time=entry_time,
            location_label=location_label,
            location_address=location_address,
            location_url=location_url,
        )
        text_content = get_omaggio_email_text(
            participant_name=name,
            event_title=event_model.title or "",
            event_date=event_model.date or "",
            event_location=event_model.location_hint or "",
            entry_time=entry_time,
            location_label=location_label,
            location_address=location_address,
            location_url=location_url,
        )
        subject = f"Il tuo invito – {event_model.title}"
        return EmailMessage(
            to_email=participant.email,
            subject=subject,
            text_content=text_content,
            html_content=html_content,
            attachment=pdf_attachment,
            category="omaggio",
        )
