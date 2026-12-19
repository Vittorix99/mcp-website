from dataclasses import dataclass, field
from typing import Any, List, Optional

from .base import FirestoreModel


@dataclass
class Job(FirestoreModel):
    """Base lifecycle state for background jobs."""

    type: str = ""
    status: str = "queued"
    percent: int = 0
    created_at: Optional[Any] = None
    started_at: Optional[Any] = None
    updated_at: Optional[Any] = None
    finished_at: Optional[Any] = None
    error: Optional[str] = None


@dataclass
class LocationJob(Job):
    """Job payload for bulk location-email sending."""

    type: str = "send_location"
    event_id: Optional[str] = field(default=None, metadata={"firestore_name": "event_id"})
    address: Optional[str] = None
    link: Optional[str] = None
    message: Optional[str] = None
    total: int = 0
    sent: int = 0
    failed: int = 0
    # Participants already attempted without success: later batches of the same job skip them.
    failed_ids: List[str] = field(default_factory=list)


@dataclass
class EmailJob(Job):
    """Bulk omaggio or ticket emails. Like the location job it identifies people by id only."""

    event_id: Optional[str] = field(default=None, metadata={"firestore_name": "event_id"})
    # Recipients fixed at creation, processed in order; cursor counts those already handled.
    participant_ids: List[str] = field(default_factory=list)
    cursor: int = 0
    resend: bool = False
    entry_time: Optional[str] = None
    total: int = 0
    sent: int = 0
    failed: int = 0
    skipped: int = 0
    uncertain: int = 0
    # Another run was mailing them when the job got there; their outcome is on the participant.
    in_progress: int = 0
    in_progress_ids: List[str] = field(default_factory=list)
    remaining: int = 0
    failed_ids: List[str] = field(default_factory=list)
    uncertain_ids: List[str] = field(default_factory=list)
    # Consecutive batches that reached nobody: stops a job that would re-queue itself forever.
    idle_batches: int = 0
    # Unknown provider outcomes in a row, across batches.
    consecutive_unknown: int = 0
    # Set when a new request replaces a job that stopped updating.
    interrupted: bool = False


@dataclass
class AnalyticsJob(Job):
    """Job payload for analytics snapshot rebuilds."""

    type: str = "analytics_rebuild"
    target_event_id: Optional[str] = field(default=None, metadata={"firestore_name": "target_event_id"})
    scope: Optional[str] = None
    reason: Optional[str] = None
