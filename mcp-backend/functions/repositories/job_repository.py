import random
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Iterable, Optional, Tuple, Type

from google.api_core.exceptions import Aborted
from google.cloud.firestore_v1 import FieldFilter
from google.cloud.firestore_v1 import transactional as _fs_transactional

from config.firebase_config import db
from errors.service_errors import ConflictError
from models import AnalyticsJob, EmailJob, Job, LocationJob
from repositories.base import BaseRepository


JOBS_COLLECTION = "jobs"
LOCATION_JOBS_COLLECTION = "location_jobs"
ANALYTICS_JOBS_COLLECTION = "analytics_jobs"
# Runs of a whole job transaction aborted by contention (each already makes the client's own commit attempts).
TRANSACTION_RUNS = 4


def _run_transaction(function, *args):
    """A read lock timeout is not retried by the client: run again, so that contention never strands a job.

    Every run gets its own wrapper, because the client's one keeps retry state and cannot be shared by threads.
    """
    for run in range(1, TRANSACTION_RUNS + 1):
        try:
            return _fs_transactional(function)(db.transaction(), *args)
        except (Aborted, ValueError) as exc:  # ValueError: the client library exhausted its commit attempts
            aborted = isinstance(exc, Aborted) or isinstance(exc.__cause__, Aborted)
            if not aborted or run == TRANSACTION_RUNS:
                raise
            time.sleep(random.uniform(0.1, 0.5) * run)


def _claim_queued_tx(transaction, job_ref):
    snap = job_ref.get(transaction=transaction)
    if not snap.exists:
        return False
    payload = snap.to_dict() or {}
    if payload.get("status") != "queued":
        return False
    transaction.update(
        job_ref,
        {
            "status": "running",
            "started_at": datetime.now(timezone.utc),
            "updated_at": datetime.now(timezone.utc),
        },
    )
    return True


def _update_running_tx(transaction, job_ref, changes):
    snap = job_ref.get(transaction=transaction)
    if not snap.exists or (snap.to_dict() or {}).get("status") != "running":
        return False
    transaction.update(job_ref, changes)
    return True


def _as_utc(value: Any) -> Optional[datetime]:
    if not isinstance(value, datetime):
        return None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _start_exclusive_tx(transaction, collection, new_ref, job: EmailJob, stale_after: timedelta):
    """Create the job unless one of the same type is active for the event; the query is part of the transaction."""
    now = datetime.now(timezone.utc)
    query = (collection.where(filter=FieldFilter("type", "==", job.type))
             .where(filter=FieldFilter("event_id", "==", job.event_id)))
    stale = []
    for snap in query.stream(transaction=transaction):
        active = EmailJob.from_firestore(snap.to_dict() or {}, snap.id)
        if active.status not in ("queued", "running"):
            continue
        touched_at = _as_utc(active.updated_at)
        if touched_at is None or now - touched_at > stale_after:
            stale.append(snap.reference)
            continue
        # Those it already failed on, or left to another run, will not be tried again by this job.
        covered = set(active.participant_ids) - set(active.failed_ids) - set(active.in_progress_ids)
        if active.resend != job.resend or not set(job.participant_ids) <= covered:
            raise ConflictError("Un altro invio è in corso per questo evento: riprova quando è terminato")
        if active.status == "queued":
            # Writing it again fires the trigger, in case the first event was lost.
            changes = {"updated_at": now, "last_kicked_at": now}
            if job.entry_time:
                changes["entry_time"] = job.entry_time
            transaction.update(snap.reference, changes)
        return snap.id, active
    for ref in stale:
        transaction.update(ref, {"status": "failed", "interrupted": True,
                                 "error": "Invio interrotto: sostituito da una nuova richiesta",
                                 "finished_at": now, "updated_at": now})
    transaction.set(new_ref, job.to_firestore(include_none=True))
    return new_ref.id, job


class JobRepository(BaseRepository[Job]):
    def __init__(self, collection_name: str = JOBS_COLLECTION, model_cls: Type[Job] = Job) -> None:
        super().__init__(collection_name, model_cls)

    def create_from_model(self, job: Job) -> str:
        doc_ref = self.collection.document()
        doc_ref.set(job.to_firestore(include_none=True))
        return doc_ref.id

    def get_model(self, job_id: str) -> Optional[Job]:
        return self.get_by_id(job_id)

    def update(self, job_id: str, payload: Dict[str, Any]) -> None:
        self.collection.document(job_id).update(payload)

    def update_from_model(self, job_id: str, job: Job) -> None:
        self.collection.document(job_id).update(job.to_firestore(include_none=False))

    def set(self, job_id: str, payload: Dict[str, Any], merge: bool = True) -> None:
        self.collection.document(job_id).set(payload, merge=merge)

    def get_raw(self, job_id: str) -> Optional[Dict[str, Any]]:
        snap = self.collection.document(job_id).get()
        if not snap.exists:
            return None
        payload = snap.to_dict() or {}
        payload["id"] = snap.id
        return payload

    def stream_raw_by_type(self, job_type: str) -> Iterable[Tuple[str, Dict[str, Any]]]:
        snaps = self.collection.where(filter=FieldFilter("type", "==", job_type)).stream()
        for snap in snaps:
            yield snap.id, (snap.to_dict() or {})

    def claim_queued(self, job_id: str) -> bool:
        job_ref = self.collection.document(job_id)
        return _run_transaction(_claim_queued_tx, job_ref)


class LocationJobRepository(JobRepository):
    def __init__(self) -> None:
        super().__init__(LOCATION_JOBS_COLLECTION, LocationJob)


class EmailJobRepository(JobRepository):
    """Omaggio and ticket jobs share the location jobs' collection, trigger and rules; "type" tells them apart."""

    def __init__(self) -> None:
        super().__init__(LOCATION_JOBS_COLLECTION, EmailJob)

    def update_running(self, job_id: str, changes: Dict[str, Any]) -> bool:
        """Write only while the job is still running: a replaced job must stay as the replacement left it."""
        return _run_transaction(_update_running_tx, self.collection.document(job_id), changes)

    def start_exclusive(self, job: EmailJob, *, stale_after: timedelta) -> Tuple[str, EmailJob]:
        """Return the job that will send to these people: the new one or the active one that already covers them."""
        try:
            return _run_transaction(
                _start_exclusive_tx, self.collection, self.collection.document(), job, stale_after)
        except (Aborted, ValueError) as exc:  # ValueError: the client library exhausted its commit attempts
            raise ConflictError("Un altro invio sta partendo per questo evento: riprova") from exc


class AnalyticsJobRepository(JobRepository):
    def __init__(self) -> None:
        super().__init__(ANALYTICS_JOBS_COLLECTION, AnalyticsJob)
