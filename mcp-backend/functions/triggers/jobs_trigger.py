import logging

from firebase_functions import firestore_fn

from config.function_secrets import secrets_for_function, validate_function_providers
from config.firebase_config import region
from services.events.email_jobs_service import EMAIL_JOB_TYPES, EmailJobsService
from services.events.location_service import LocationService
from services.core.analytics_snapshot_service import AnalyticsSnapshotService

logger = logging.getLogger("jobs_trigger")
location_service = LocationService()
email_jobs_service = EmailJobsService()
analytics_snapshot_service = AnalyticsSnapshotService()


def _snapshot_to_dict(snapshot):
    if snapshot is None:
        return {}
    if hasattr(snapshot, "to_dict"):
        return snapshot.to_dict() or {}
    if isinstance(snapshot, dict):
        return snapshot
    return {}


def _event_after_data(event):
    data = getattr(event, "data", None)
    after = getattr(data, "after", None)
    if after is not None:
        return _snapshot_to_dict(after)
    return _snapshot_to_dict(data)


@firestore_fn.on_document_written(document="location_jobs/{jobId}", region=region,
                                  secrets=secrets_for_function("process_send_location_job"))
def process_send_location_job(event: firestore_fn.Event):
    validate_function_providers("process_send_location_job")
    """Trigger Firestore: avvia il worker dei job queued in location_jobs (location, omaggi, biglietti)."""
    job_dict = _event_after_data(event)
    job_type = job_dict.get("type")
    job_status = job_dict.get("status")

    job_id = event.params.get("jobId") if event.params else None

    logger.info(
        "process_send_location_job: jobId=%s type=%s status=%s",
        job_id, job_type, job_status,
    )

    if job_id and job_type == "send_location" and job_status == "queued":
        logger.info("process_send_location_job: processing job %s", job_id)
        location_service._worker_send_location(job_id)
    elif job_id and job_type in EMAIL_JOB_TYPES and job_status == "queued":
        logger.info("process_send_location_job: processing email job %s", job_id)
        email_jobs_service.run(job_id)
    else:
        logger.info(
            "process_send_location_job: skipping job %s (type=%s status=%s)",
            job_id, job_type, job_status,
        )


@firestore_fn.on_document_written(document="analytics_jobs/{jobId}", region=region)
def process_analytics_rebuild_job(event: firestore_fn.Event):
    """Trigger Firestore: avvia worker analytics su create/update di analytics_jobs."""
    job_dict = _event_after_data(event)
    job_type = job_dict.get("type")
    job_status = job_dict.get("status")

    job_id = event.params.get("jobId") if event.params else None
    logger.info(
        "process_analytics_rebuild_job: jobId=%s type=%s status=%s",
        job_id,
        job_type,
        job_status,
    )

    if job_id and job_type == "analytics_rebuild" and job_status == "queued":
        logger.info("process_analytics_rebuild_job: processing job %s", job_id)
        analytics_snapshot_service.process_rebuild_job(job_id)
    else:
        logger.info(
            "process_analytics_rebuild_job: skipping job %s (type=%s status=%s)",
            job_id,
            job_type,
            job_status,
        )
