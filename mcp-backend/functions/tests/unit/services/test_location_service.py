from dataclasses import replace

from models import Event, EventLocation, EventParticipant, LocationJob
from dto.participant_api import SendLocationToAllRequestDTO
from repositories.job_repository import LOCATION_JOBS_COLLECTION
from services.events import location_service as location_module
from services.events.location_service import LocationService


class _EventRepo:
    def __init__(self):
        self.event = Event(id="event-1", title="Evento", date="06-05-2026", start_time="21:00", end_time="23:00")

    def get_model(self, event_id):
        return self.event if event_id == "event-1" else None


class _ParticipantRepo:
    def __init__(self, participants):
        self.participants = participants
        self.updated = []

    def stream(self, event_id):
        return iter(self.participants)

    def update_from_model(self, event_id, participant_id, participant):
        self.updated.append((event_id, participant_id, participant))


class _EventLocationRepo:
    def __init__(self, locations=None):
        self.locations = dict(locations or {})

    def get(self, event_id):
        return self.locations.get(event_id)

    def upsert_all(self, event_id, location):
        self.locations[event_id] = location

    def set_published(self, event_id, published):
        location = self.get(event_id) or EventLocation()
        location.published = published
        self.locations[event_id] = location

    def merge_public_fields(self, event_id, location):
        existing = self.get(event_id) or EventLocation()
        existing.label = location.label
        existing.maps_url = location.maps_url
        existing.maps_embed_url = location.maps_embed_url
        self.locations[event_id] = existing

    def merge_address(self, event_id, address, maps_url):
        existing = self.get(event_id) or EventLocation()
        existing.address = address
        existing.maps_url = maps_url
        self.locations[event_id] = existing


class _LocationJobRepo:
    def __init__(self, job=None):
        self.created = None
        self.job = job
        self.updates = []
        self.raw_jobs = []

    def create_from_model(self, job):
        self.created = job
        return "location-job-1"

    def claim_queued(self, job_id):
        return True

    def get_model(self, job_id):
        return self.job

    def update(self, job_id, payload):
        self.updates.append((job_id, payload))

    def stream_raw_by_type(self, job_type):
        return iter(self.raw_jobs)


class _MailService:
    def send(self, email):
        return True


def test_start_send_location_job_creates_location_job_payload():
    participants = [
        EventParticipant(id="p1", event_id="event-1", email="one@example.com", location_sent=False),
        EventParticipant(id="p2", event_id="event-1", email="", location_sent=False),
        EventParticipant(id="p3", event_id="event-1", email="done@example.com", location_sent=True),
    ]
    job_repo = _LocationJobRepo()
    service = LocationService(
        event_repository=_EventRepo(),
        participant_repository=_ParticipantRepo(participants),
        job_repository=job_repo,
        mail_service_instance=_MailService(),
        location_event_repository=_EventLocationRepo(),
    )

    result = service.start_send_location_job(
        SendLocationToAllRequestDTO(
            event_id="event-1",
            address="Via Roma",
            link="https://maps.example",
            message="Ingresso A",
        )
    )

    assert result.job_id == "location-job-1"
    assert result.job_collection == LOCATION_JOBS_COLLECTION
    assert isinstance(job_repo.created, LocationJob)
    assert job_repo.created.event_id == "event-1"
    assert job_repo.created.address == "Via Roma"
    assert job_repo.created.link == "https://maps.example"
    assert job_repo.created.message == "Ingresso A"
    assert job_repo.created.total == 1
    assert job_repo.created.sent == 0
    assert job_repo.created.failed == 0


def test_start_send_location_job_kicks_existing_queued_location_job():
    participants = [
        EventParticipant(id="p1", event_id="event-1", email="one@example.com", location_sent=False),
    ]
    job_repo = _LocationJobRepo()
    job_repo.raw_jobs = [
        ("location-job-queued", {"type": "send_location", "status": "queued", "event_id": "event-1"})
    ]
    service = LocationService(
        event_repository=_EventRepo(),
        participant_repository=_ParticipantRepo(participants),
        job_repository=job_repo,
        mail_service_instance=_MailService(),
        location_event_repository=_EventLocationRepo(),
    )

    result = service.start_send_location_job(
        SendLocationToAllRequestDTO(
            event_id="event-1",
            address="Via Milano",
            link="https://maps.example/new",
            message="Ingresso B",
        )
    )

    assert result.job_id == "location-job-queued"
    assert result.status == "queued"
    assert job_repo.created is None
    assert job_repo.updates[0][0] == "location-job-queued"
    assert job_repo.updates[0][1]["address"] == "Via Milano"
    assert job_repo.updates[0][1]["link"] == "https://maps.example/new"
    assert job_repo.updates[0][1]["message"] == "Ingresso B"
    assert job_repo.updates[0][1]["total"] == 1


def test_worker_send_location_processes_location_job(monkeypatch):
    participants = [
        EventParticipant(id="p1", event_id="event-1", name="One", email="one@example.com", location_sent=False),
        EventParticipant(id="p2", event_id="event-1", name="Two", email="", location_sent=False),
    ]
    job = LocationJob(
        event_id="event-1",
        address="Via Roma",
        link="https://maps.example",
        message="Ingresso A",
        total=0,
    )
    participant_repo = _ParticipantRepo(participants)
    job_repo = _LocationJobRepo(job=job)
    monkeypatch.setattr(location_module, "build_location_email_payload", lambda *args, **kwargs: ("subject", "text", "html"))
    monkeypatch.setattr(location_module, "_send_with_retry", lambda *args, **kwargs: True)

    location_repo = _EventLocationRepo(
        {"event-1": EventLocation(address="Via Roma", maps_url="https://maps.example")}
    )
    service = LocationService(
        event_repository=_EventRepo(),
        participant_repository=participant_repo,
        job_repository=job_repo,
        mail_service_instance=_MailService(),
        location_event_repository=location_repo,
    )

    service._worker_send_location("location-job-1")

    assert participant_repo.updated[0][0] == "event-1"
    assert participant_repo.updated[0][1] == "p1"
    assert participant_repo.updated[0][2].location_job_id == "location-job-1"
    assert any(update[0] == "location-job-1" and update[1].get("status") == "completed" for update in job_repo.updates)
    assert any(update[1].get("total") == 2 for update in job_repo.updates)
    assert any(update[1].get("sent") == 1 and update[1].get("failed") == 1 for update in job_repo.updates)


def test_long_location_job_continues_in_batches_until_everyone_is_attempted(monkeypatch):
    """One send per run here: each run re-queues, nobody is mailed twice and a failure is not retried forever."""
    participants = [EventParticipant(id=f"p{n}", event_id="event-1", name=f"N{n}", email=f"n{n}@example.com")
                    for n in range(4)]
    state = {"job": LocationJob(event_id="event-1", address="Via Roma", total=4, status="queued")}
    attempts = []

    class Participants(_ParticipantRepo):
        def update_from_model(self, event_id, participant_id, participant):
            self.participants = [participant if row.id == participant_id else row for row in self.participants]

    class Jobs(_LocationJobRepo):
        def claim_queued(self, job_id):
            if state["job"].status != "queued":
                return False
            state["job"] = replace(state["job"], status="running")
            return True

        def get_model(self, job_id):
            return state["job"]

        def update(self, job_id, payload):
            state["job"] = replace(state["job"], **{k: v for k, v in payload.items() if hasattr(state["job"], k)})

    def send(email, *args, **kwargs):
        attempts.append(email)
        return email != "n1@example.com"

    monkeypatch.setattr(location_module, "LOCATION_BATCH_SECONDS", 0)
    monkeypatch.setattr(location_module, "LOCATION_MIN_INTERVAL", 0)
    monkeypatch.setattr(location_module, "build_location_email_payload", lambda *a, **k: ("s", "t", "h"))
    monkeypatch.setattr(location_module, "_send_with_retry", send)
    service = LocationService(event_repository=_EventRepo(), participant_repository=Participants(participants),
                              job_repository=Jobs(), mail_service_instance=_MailService(),
                              location_event_repository=_EventLocationRepo())

    statuses = []
    for _ in range(10):
        service._worker_send_location("location-job-1")
        statuses.append(state["job"].status)
        if state["job"].status != "queued":
            break

    assert statuses == ["queued", "queued", "queued", "completed"]
    assert attempts == [f"n{n}@example.com" for n in range(4)]
    job = state["job"]
    assert (job.sent, job.failed, job.total, job.percent, job.failed_ids) == (3, 1, 4, 100, ["p1"])

