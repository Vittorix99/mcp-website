"""One provider call per person: claim, send, record the outcome. Shared by tickets and omaggio emails."""
import logging
import random
import time
from dataclasses import replace
from datetime import datetime
from typing import Callable, Optional

from config.location_config import LOCATION_BASE_DELAY, LOCATION_MAX_DELAY
from config.runtime_settings import RuntimeConfigurationError
from domain.delivery_rules import DeliveryKind, DeliveryMode, DeliveryOutcome
from interfaces.repositories import ParticipantRepositoryProtocol
from services.core.error_logs_service import log_external_error
from services.communications.mail_service import EmailMessage, MailDeliveryUnknownError, MailService
from utils.safe_logging import redact_sensitive

logger = logging.getLogger("EmailDelivery")

# Budget of one provider call outside the bulk jobs, well inside the 60 s function timeout.
SINGLE_SEND_SECONDS = 30.0
# A shorter remaining budget would turn a normal answer into a timeout, that is an uncertain delivery.
MIN_SEND_SECONDS = 10.0


def deliver_once(
    message: EmailMessage,
    *,
    kind: DeliveryKind,
    event_id: str,
    participant_id: str,
    repository: ParticipantRepositoryProtocol,
    mail: MailService,
    mode: DeliveryMode,
    record_sent: Callable[[], None],
    requested_at: Optional[datetime] = None,
    deadline: Optional[float] = None,
    attempts: int = 1,
) -> DeliveryOutcome:
    """An exception from here means that nothing was sent; after the claim every result is returned."""
    if deadline is not None and deadline - time.monotonic() < MIN_SEND_SECONDS:
        return DeliveryOutcome.DEFERRED
    refusal = repository.claim_delivery(event_id, participant_id, kind, mode=mode, requested_at=requested_at)
    if refusal is not None:
        return refusal
    single = deadline is None  # not a bulk job, which reports its failures in the job document
    if single:
        deadline = time.monotonic() + SINGLE_SEND_SECONDS
    outcome = _send(replace(message, deadline=deadline, at_most_once=True), mail, participant_id, attempts)
    try:
        if outcome is DeliveryOutcome.SENT:
            record_sent()
        else:
            repository.settle_delivery(event_id, participant_id, kind, outcome)
    except Exception as exc:
        # The claim stays on "sending" and expires into "uncertain": nobody is mailed again automatically.
        logger.error("Error processing ticket: %s outcome %s not recorded for %s: %s",
                     kind.name, outcome.value, participant_id, redact_sensitive(str(exc)))
        outcome = DeliveryOutcome.UNCERTAIN
    if single and outcome is not DeliveryOutcome.SENT:
        # The mail service skips the admin error log for bounded calls. No email address in it.
        log_external_error(
            service="MailerSend", operation="send_email", source="services.events.delivery",
            message=f"{kind.name} email {outcome.value}",
            context={"event_id": event_id, "participant_id": participant_id})
    return outcome


def _send(message: EmailMessage, mail: MailService, participant_id: str, attempts: int) -> DeliveryOutcome:
    """Only a definite refusal is repeated."""
    delay = LOCATION_BASE_DELAY
    for attempt in range(1, attempts + 1):
        try:
            if mail.send(message):
                return DeliveryOutcome.SENT
        except RuntimeConfigurationError:
            logger.error("Email for %s not sent: mail provider is not configured", participant_id)
            return DeliveryOutcome.FAILED
        except MailDeliveryUnknownError:
            logger.warning("Unknown delivery for %s: explicit resend required", participant_id)
            return DeliveryOutcome.UNCERTAIN
        except Exception as exc:
            logger.error("Unknown delivery for %s: %s", participant_id, redact_sensitive(str(exc)))
            return DeliveryOutcome.UNCERTAIN
        if attempt == attempts or message.deadline - time.monotonic() - delay < MIN_SEND_SECONDS:
            break
        time.sleep(delay * (0.8 + 0.2 * random.random()))
        delay = min(delay * 2, LOCATION_MAX_DELAY)
    return DeliveryOutcome.FAILED
