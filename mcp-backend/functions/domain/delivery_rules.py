"""Who may receive a ticket or omaggio email now, decided from the delivery fields stored on the participant.

The fields record one attempt: "sending" is written before the provider call and is the claim; "sent", "failed" and
"uncertain" are its outcome. "failed" means the provider refused, so the email can be sent again. "uncertain" means
it may have arrived: only an explicit resend of one person may try again.
"""
from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import Enum
from typing import Any, Mapping, Optional

from models import EventParticipant, PaymentMethod

# No function lives longer than 60 s, so an older claim belongs to an instance that died around the provider call.
CLAIM_EXPIRES_AFTER = timedelta(minutes=5)


class DeliveryOutcome(str, Enum):
    SENDING = "sending"
    SENT = "sent"
    FAILED = "failed"
    UNCERTAIN = "uncertain"
    # Not attempted by this caller:
    ALREADY_SENT = "already_sent"
    IN_PROGRESS = "in_progress"
    NOT_ELIGIBLE = "not_eligible"
    DEFERRED = "deferred"


class DeliveryMode(Enum):
    AUTOMATIC = "automatic"  # creation trigger: one attempt ever, whatever its outcome
    PENDING = "pending"      # operator, people still to send: skips sent, running and uncertain deliveries
    RESEND = "resend"        # operator, explicit resend: only an overlapping delivery stops it


@dataclass(frozen=True)
class DeliveryKind:
    name: str
    sent_field: str
    status_field: str
    at_field: str
    # Older sticky flag without an outcome, still read by the creation trigger.
    started_field: Optional[str] = None


TICKET = DeliveryKind("ticket", "ticket_sent", "ticket_delivery_status", "ticket_delivery_at",
                      "ticket_delivery_started")
OMAGGIO = DeliveryKind("omaggio", "omaggio_email_sent", "omaggio_delivery_status", "omaggio_delivery_at")
# Written only by the claim and its outcome, never by an edit of the participant.
DELIVERY_STATE_FIELDS = tuple(name for kind in (TICKET, OMAGGIO)
                              for name in (kind.status_field, kind.at_field, kind.started_field) if name)


def effective_status(kind: DeliveryKind, data: Mapping[str, Any], now: datetime) -> Optional[str]:
    """Stored status, except that an attempt whose outcome nobody can know any more reads as uncertain."""
    status, changed_at = data.get(kind.status_field), data.get(kind.at_field)
    if status == DeliveryOutcome.SENDING.value and (changed_at is None or now - changed_at > CLAIM_EXPIRES_AFTER):
        return DeliveryOutcome.UNCERTAIN.value
    # The version without statuses left only its flag: the email may have arrived, however long ago that was.
    if status is None and kind.started_field and data.get(kind.started_field) and not data.get(kind.sent_field):
        return DeliveryOutcome.UNCERTAIN.value
    return status


def delivery_refusal(kind: DeliveryKind, data: Mapping[str, Any], *, mode: DeliveryMode, now: datetime,
                     requested_at: Optional[datetime] = None) -> Optional[DeliveryOutcome]:
    """Why this delivery must not start, or None when it may."""
    if mode is DeliveryMode.AUTOMATIC:
        started_before = bool(kind.started_field and data.get(kind.started_field))
        return DeliveryOutcome.ALREADY_SENT if data.get(kind.sent_field) or started_before else None

    status = effective_status(kind, data, now)
    if status == DeliveryOutcome.SENDING.value:
        return DeliveryOutcome.IN_PROGRESS
    if mode is DeliveryMode.RESEND:
        # Another delivery ran while this request was being prepared: this one is its duplicate.
        changed_at = data.get(kind.at_field)
        overlapped = (status in (DeliveryOutcome.SENT.value, DeliveryOutcome.UNCERTAIN.value)
                      and requested_at is not None and changed_at is not None and changed_at >= requested_at)
        return DeliveryOutcome.IN_PROGRESS if overlapped else None

    # The status also counts: an edit form opened before the delivery can write ticket_sent back to false.
    if data.get(kind.sent_field) or status == DeliveryOutcome.SENT.value:
        return DeliveryOutcome.ALREADY_SENT
    if status == DeliveryOutcome.UNCERTAIN.value:
        return DeliveryOutcome.UNCERTAIN
    return None


def is_omaggio(participant: EventParticipant) -> bool:
    return participant.payment_method is PaymentMethod.OMAGGIO


def expects_ticket(participant: EventParticipant) -> bool:
    """The admin's "biglietto da inviare": not sent, not an omaggio, not added with "senza invio"."""
    return (not participant.ticket_sent and not is_omaggio(participant)
            and participant.send_ticket_on_create is not False)
