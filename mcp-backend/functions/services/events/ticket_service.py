import logging
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from google.cloud import firestore

from domain.delivery_rules import TICKET, DeliveryMode, DeliveryOutcome
from interfaces.repositories import EventRepositoryProtocol, MessageRepositoryProtocol, ParticipantRepositoryProtocol
from models import ContactMessage, Event, EventParticipant
from repositories.event_repository import EventRepository
from repositories.message_repository import MessageRepository
from repositories.participant_repository import ParticipantRepository
from services.events.delivery import deliver_once
from services.communications.mail_service import EmailMessage, MailService, mail_service
from utils.templates_mail import get_ticket_email_template, get_ticket_email_text
from utils.safe_logging import redact_sensitive


LOCATION_TO_FOLLOW = "Comunicata via email"


class TicketService:
    def __init__(
        self,
        event_repository: Optional[EventRepositoryProtocol] = None,
        participant_repository: Optional[ParticipantRepositoryProtocol] = None,
        message_repository: Optional[MessageRepositoryProtocol] = None,
        mail_service_instance: Optional[MailService] = None,
    ):
        self.logger = logging.getLogger("TicketService")
        self.event_repository = event_repository or EventRepository()
        self.participant_repository = participant_repository or ParticipantRepository()
        self.message_repository = message_repository or MessageRepository()
        self.mail_service = mail_service_instance or mail_service

    def _normalize_participant(self, payload: Any) -> EventParticipant:
        if isinstance(payload, EventParticipant):
            return payload
        if isinstance(payload, dict):
            return EventParticipant.from_firestore(payload, doc_id=None)
        raise ValueError("participant_data must be an EventParticipant or dict")

    @staticmethod
    def _participant_payload(participant: EventParticipant) -> Dict[str, Any]:
        return {
            "id": participant.id,
            "name": participant.name,
            "surname": participant.surname,
            "email": participant.email,
            "phone": participant.phone,
            "membershipId": participant.membership_id,
            "entered": participant.entered,
            "ticket_sent": participant.ticket_sent,
            "price": participant.price,
            "riduzione": participant.riduzione,
        }

    @staticmethod
    def _event_payload(event: Event) -> Dict[str, Any]:
        return {
            "id": event.id,
            "title": event.title,
            "date": event.date,
            "startTime": event.start_time or "",
            "endTime": event.end_time or "",
            "locationHint": event.location_hint,
            # The ticket email reads "location"; without a hint the address is sent later by email.
            "location": (event.location_hint or "").strip() or LOCATION_TO_FOLLOW,
            "image": event.image,
            "type": event.purchase_mode.value if event.purchase_mode else None,
        }

    def process_new_ticket(self, participant_id: str, participant_data: Any, send: bool = True,
                           *, automatic: bool = False) -> Dict[str, Any]:
        requested_at = datetime.now(timezone.utc)
        try:
            participant = self._normalize_participant(participant_data)
            event_id = participant.event_id
            if not event_id:
                self.logger.warning("Missing event_id")
                return {"success": False, "error": "Missing event_id"}

            event_model = self.event_repository.get_model(event_id)
            if not event_model:
                return {"success": False, "error": f"Event {event_id} not found"}

            if not send:
                return {"success": True}

            if not participant.email:
                return {"success": False, "error": "Missing participant email"}
            outcome = self.deliver_ticket(
                participant_id, participant, event_model, requested_at=requested_at,
                mode=DeliveryMode.AUTOMATIC if automatic else DeliveryMode.RESEND)
            if outcome is DeliveryOutcome.SENT:
                return {"success": True}
            if outcome is DeliveryOutcome.ALREADY_SENT:
                return {"success": True, "skipped": True}
            if outcome is DeliveryOutcome.IN_PROGRESS:
                return {"success": False, "in_progress": True,
                        "error": "Invio già in corso per questa persona: ricarica prima di riprovare"}
            if outcome is DeliveryOutcome.UNCERTAIN:
                return {"success": False, "uncertain": True,
                        "error": "Esito dell'invio incerto: l'email potrebbe essere arrivata"}
            return {"success": False, "error": "Failed to send email"}

        except Exception as exc:
            self.logger.error("Error processing ticket: %s", redact_sensitive(str(exc)))
            self.log_failed_ticket_email(participant_id, participant_data, str(exc))
            return {"success": False, "error": str(exc)}

    def deliver_ticket(
        self,
        participant_id: str,
        participant: EventParticipant,
        event_model: Event,
        *,
        mode: DeliveryMode,
        requested_at: Optional[datetime] = None,
        deadline: Optional[float] = None,
        attempts: int = 1,
    ) -> DeliveryOutcome:
        """Send one ticket email. An exception means that nothing was sent."""
        event_id = participant.event_id
        event_payload = self._event_payload(event_model)
        ticket_payload = self._participant_payload(participant)
        message = EmailMessage(
            to_email=participant.email,
            subject=f"La tua partecipazione per {event_payload.get('title')}",
            text_content=get_ticket_email_text(ticket_payload, event_payload),
            html_content=get_ticket_email_template(ticket_payload, event_payload),
            category="ticket",
        )
        return deliver_once(
            message,
            kind=TICKET,
            event_id=event_id,
            participant_id=participant_id,
            repository=self.participant_repository,
            mail=self.mail_service,
            mode=mode,
            record_sent=lambda: self.participant_repository.mark_ticket_sent(event_id, participant_id),
            requested_at=requested_at,
            deadline=deadline,
            attempts=attempts,
        )

    def log_failed_ticket_email(self, participant_id: str, participant_data: Any, error_message: str) -> None:
        try:
            participant = self._normalize_participant(participant_data)
            message = ContactMessage(
                subject="Ticket email failed",
                participant_id=participant_id,
                event_id=participant.event_id,
                email=participant.email,
                name=participant.name,
                error_message=error_message,
                timestamp=firestore.SERVER_TIMESTAMP,
            )
            self.message_repository.create_from_model(message)
            # ERROR on purpose: production drops INFO, and the ticket email alert matches this message.
            self.logger.error("Ticket email failure logged for %s", participant_id)
        except Exception as exc:
            self.logger.error("Failed to log ticket email failure: %s", redact_sensitive(str(exc)))
