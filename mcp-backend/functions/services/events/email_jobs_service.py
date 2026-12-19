"""Bulk omaggio and ticket emails as background jobs, on the same collection, trigger and limits as the location job.

A batch stops starting people after LOCATION_BATCH_SECONDS, writes the job back as "queued" and the trigger continues
it from the cursor. Whoever was not reached stays unsent and is counted in the job's "remaining".
"""
import logging
import time
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from typing import List, Optional

from config.location_config import (
    LOCATION_BATCH_SECONDS,
    LOCATION_MAX_RETRIES,
    LOCATION_MIN_INTERVAL,
    LOCATION_SEND_DEADLINE_SECONDS,
)
from domain.delivery_rules import (
    OMAGGIO,
    TICKET,
    DeliveryMode,
    DeliveryOutcome,
    delivery_refusal,
    expects_ticket,
    is_omaggio,
)
from dto.participant_api import LocationJobResponseDTO, SendOmaggioEmailsRequestDTO, SendTicketsJobRequestDTO
from errors.service_errors import NotFoundError
from interfaces.repositories import (
    EmailJobRepositoryProtocol,
    EventRepositoryProtocol,
    ParticipantRepositoryProtocol,
)
from interfaces.services import TicketServiceProtocol
from models import EmailJob, Event, EventParticipant
from repositories.event_location_repository import EventLocationRepository
from repositories.event_repository import EventRepository
from repositories.job_repository import LOCATION_JOBS_COLLECTION, EmailJobRepository
from repositories.participant_repository import ParticipantRepository
from services.communications.mail_service import MailService, mail_service
from services.events.omaggio_service import OmaggioEmailService
from services.events.ticket_service import TicketService
from utils.safe_logging import redact_sensitive

logger = logging.getLogger("EmailJobsService")

OMAGGIO_JOB_TYPE = "send_omaggio"
TICKET_JOB_TYPE = "send_ticket"
EMAIL_JOB_TYPES = (OMAGGIO_JOB_TYPE, TICKET_JOB_TYPE)
# Every person updates the job and a batch lives at most 60 s: a queued or running job silent for this long is
# interrupted and a new request replaces it. The frontend applies the same rule (docs/backend/BACKEND_DOCS.md).
EMAIL_JOB_STALE_AFTER = timedelta(minutes=2)
MAX_IDLE_BATCHES = 3
# The provider is not answering: stop instead of leaving everybody else uncertain too.
MAX_CONSECUTIVE_UNKNOWN = 3

_COUNTERS = {
    DeliveryOutcome.SENT: "sent",
    DeliveryOutcome.FAILED: "failed",
    DeliveryOutcome.UNCERTAIN: "uncertain",
    # Being mailed by another run right now: not a resend candidate, and this job cannot know how it ends.
    DeliveryOutcome.IN_PROGRESS: "in_progress",
    DeliveryOutcome.ALREADY_SENT: "skipped",
    DeliveryOutcome.NOT_ELIGIBLE: "skipped",
}


class _Replaced(Exception):
    """This worker's job is no longer running: it must neither send nor write any more."""


class EmailJobsService:
    def __init__(
        self,
        event_repository: Optional[EventRepositoryProtocol] = None,
        participant_repository: Optional[ParticipantRepositoryProtocol] = None,
        job_repository: Optional[EmailJobRepositoryProtocol] = None,
        location_repository: Optional[EventLocationRepository] = None,
        ticket_service: Optional[TicketServiceProtocol] = None,
        mail_service_instance: Optional[MailService] = None,
    ) -> None:
        self.event_repository = event_repository or EventRepository()
        self.participant_repository = participant_repository or ParticipantRepository()
        self.job_repository = job_repository or EmailJobRepository()
        mail = mail_service_instance or mail_service
        self.ticket_service = ticket_service or TicketService(
            event_repository=self.event_repository,
            participant_repository=self.participant_repository,
            mail_service_instance=mail,
        )
        self.omaggio_service = OmaggioEmailService(
            self.participant_repository, location_repository or EventLocationRepository(), self.ticket_service, mail)

    # ── Start (admin request) ──────────────────────────────────────────────────

    def start_omaggio_job(self, dto: SendOmaggioEmailsRequestDTO) -> LocationJobResponseDTO:
        requested_at = datetime.now(timezone.utc)
        self._load_event(dto.event_id)
        if dto.participant_id:
            participant = self.participant_repository.get(dto.event_id, dto.participant_id)
            if not participant or not is_omaggio(participant):
                raise NotFoundError("Omaggio non trovato")
            omaggi = [participant]
        else:
            omaggi = [p for p in self.participant_repository.stream(dto.event_id) if is_omaggio(p)]
        resend = not dto.skip_already_sent
        # People with an uncertain delivery stay in the list, so that the job reports them.
        recipients = [p.id for p in omaggi if resend or not p.omaggio_email_sent]
        return self._start(EmailJob(
            type=OMAGGIO_JOB_TYPE, event_id=dto.event_id, participant_ids=recipients, resend=resend,
            entry_time=dto.entry_time, created_at=requested_at))

    def start_ticket_job(self, dto: SendTicketsJobRequestDTO) -> LocationJobResponseDTO:
        requested_at = datetime.now(timezone.utc)
        self._load_event(dto.event_id)
        if dto.all_pending:
            recipients = [p.id for p in self.participant_repository.stream(dto.event_id) if expects_ticket(p)]
        else:
            recipients = list(dict.fromkeys(dto.participant_ids))
        return self._start(EmailJob(
            type=TICKET_JOB_TYPE, event_id=dto.event_id, participant_ids=recipients, created_at=requested_at))

    def _start(self, job: EmailJob) -> LocationJobResponseDTO:
        total = len(job.participant_ids)
        job = replace(job, total=total, remaining=total, updated_at=datetime.now(timezone.utc))
        job_id, active = self.job_repository.start_exclusive(job, stale_after=EMAIL_JOB_STALE_AFTER)
        return LocationJobResponseDTO(
            message="Job already running" if active.status == "running" else "Job queued",
            job_id=job_id,
            job_collection=LOCATION_JOBS_COLLECTION,
            total=active.total,
            status=active.status,
        )

    def _load_event(self, event_id: str) -> Event:
        event = self.event_repository.get_model(event_id)
        if not event:
            raise NotFoundError("Evento non trovato")
        return event

    # ── Worker (Firestore trigger) ─────────────────────────────────────────────

    def run(self, job_id: str) -> None:
        batch_started = time.monotonic()
        send_deadline = batch_started + LOCATION_SEND_DEADLINE_SECONDS
        job: Optional[EmailJob] = None
        # Outside the try: without the claim another invocation may own the job, so it must not be marked failed.
        if not self.job_repository.claim_queued(job_id):
            logger.info("Email job %s not claimed: already running or finished", job_id)
            return
        try:
            job = self.job_repository.get_model(job_id)
            event = self._load_event(job.event_id)
            first = job.cursor
            last_send: Optional[float] = None

            while job.cursor < len(job.participant_ids):
                now = time.monotonic()
                if now >= send_deadline or (job.cursor > first and now - batch_started >= LOCATION_BATCH_SECONDS):
                    self._pause(job_id, job, first)
                    return
                participant_id = job.participant_ids[job.cursor]
                participant = self.participant_repository.get(job.event_id, participant_id)
                if self.job_repository.get_model(job_id).status != "running":
                    raise _Replaced
                outcome = self._refusal(job, participant)
                attempted = outcome is None
                if attempted:
                    if last_send is not None and now - last_send < LOCATION_MIN_INTERVAL:
                        time.sleep(LOCATION_MIN_INTERVAL - (now - last_send))
                    outcome = self._deliver(job, event, participant, send_deadline)
                    if outcome is DeliveryOutcome.DEFERRED:
                        self._pause(job_id, job, first)
                        return
                    last_send = time.monotonic()
                job = self._record(job_id, job, participant_id, outcome, attempted)
                if job.consecutive_unknown >= MAX_CONSECUTIVE_UNKNOWN and job.remaining:
                    self._fail(job_id, job, "Il servizio email non risponde: invio interrotto")
                    return

            self._update(job_id, job, status="completed", percent=100, finished_at=datetime.now(timezone.utc))
            logger.info("Email job %s completed: sent=%s failed=%s skipped=%s uncertain=%s in_progress=%s",
                        job_id, job.sent, job.failed, job.skipped, job.uncertain, job.in_progress)
        except _Replaced:
            logger.warning("Email job %s replaced or closed: this worker stops", job_id)
        except Exception as exc:
            logger.error("Errore in worker per job %s: %s", job_id, redact_sensitive(str(exc)))
            job = job or self.job_repository.get_model(job_id)
            if job:
                try:
                    self._fail(job_id, job, f"Invio interrotto: {type(exc).__name__}")
                except _Replaced:
                    logger.warning("Email job %s replaced or closed: error not recorded on it", job_id)

    @staticmethod
    def _refusal(job: EmailJob, participant: Optional[EventParticipant]) -> Optional[DeliveryOutcome]:
        """Checks that need no PDF. The claim repeats the delivery one atomically before the provider call."""
        if participant is None:
            return DeliveryOutcome.FAILED
        wants_omaggio = job.type == OMAGGIO_JOB_TYPE
        if is_omaggio(participant) != wants_omaggio:
            return DeliveryOutcome.NOT_ELIGIBLE
        refusal = delivery_refusal(
            OMAGGIO if wants_omaggio else TICKET, participant.to_firestore(),
            mode=_mode(job), now=datetime.now(timezone.utc), requested_at=job.created_at)
        if refusal is None and not participant.email:
            return DeliveryOutcome.FAILED
        return refusal

    def _deliver(self, job: EmailJob, event: Event, participant: EventParticipant,
                 deadline: float) -> DeliveryOutcome:
        limits = dict(mode=_mode(job), requested_at=job.created_at, deadline=deadline, attempts=LOCATION_MAX_RETRIES)
        try:
            if job.type == OMAGGIO_JOB_TYPE:
                return self.omaggio_service.deliver(job.event_id, event, participant, job.entry_time, **limits)
            # The id in the path wins over a missing or different one inside the document.
            return self.ticket_service.deliver_ticket(
                participant.id, replace(participant, event_id=job.event_id), event, **limits)
        except Exception as exc:
            # Nothing was sent to this person, who can be retried; the others continue.
            logger.error("Error processing ticket: %s for %s: %s", job.type, participant.id, redact_sensitive(str(exc)))
            return DeliveryOutcome.FAILED

    def _record(self, job_id: str, job: EmailJob, participant_id: str, outcome: DeliveryOutcome,
                attempted: bool) -> EmailJob:
        counter = _COUNTERS[outcome]
        cursor = job.cursor + 1
        changes = {
            counter: getattr(job, counter) + 1,
            "cursor": cursor,
            "remaining": job.total - cursor,
            "percent": int(cursor / max(job.total, 1) * 100),
        }
        # Kept on the job: a hung provider leaves room for only one or two people in each batch.
        if attempted:
            changes["consecutive_unknown"] = (job.consecutive_unknown + 1
                                              if outcome is DeliveryOutcome.UNCERTAIN else 0)
        if counter in ("failed", "uncertain", "in_progress"):
            ids: List[str] = getattr(job, f"{counter}_ids")
            changes[f"{counter}_ids"] = [*ids, participant_id]
        return self._update(job_id, job, **changes)

    def _pause(self, job_id: str, job: EmailJob, first: int) -> None:
        """Writing "queued" fires the trigger again, which continues from the cursor."""
        idle = job.idle_batches + 1 if job.cursor == first else 0
        if idle >= MAX_IDLE_BATCHES:
            self._fail(job_id, replace(job, idle_batches=idle), "Nessun avanzamento: invio interrotto")
            return
        self._update(job_id, job, status="queued", idle_batches=idle)
        logger.info("Email job %s paused: %s still to send", job_id, job.remaining)

    def _fail(self, job_id: str, job: EmailJob, error: str) -> None:
        logger.error("Errore in worker per job %s: %s (remaining=%s)", job_id, error, job.remaining)
        self._update(job_id, job, status="failed", error=error, finished_at=datetime.now(timezone.utc))

    def _update(self, job_id: str, job: EmailJob, **changes) -> EmailJob:
        changes["updated_at"] = datetime.now(timezone.utc)
        if not self.job_repository.update_running(job_id, changes):
            raise _Replaced
        return replace(job, **changes)


def _mode(job: EmailJob) -> DeliveryMode:
    return DeliveryMode.RESEND if job.resend else DeliveryMode.PENDING
