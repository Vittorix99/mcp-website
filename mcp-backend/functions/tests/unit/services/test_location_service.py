from dataclasses import replace
import importlib
import socket
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread
from types import SimpleNamespace

import pytest
import requests

from models import Event, EventLocation, EventParticipant, LocationJob
from dto.participant_api import SendLocationToAllRequestDTO
from repositories.job_repository import LOCATION_JOBS_COLLECTION
from services.events import location_service as location_module
from services.events.location_service import LocationService


# Retain the transport before the autouse network guard; the adapter test below
# enables it only for its own SDK session and a guarded loopback connection.
_SESSION_REQUEST = requests.Session.request
_SOCKET_CONNECT = socket.socket.connect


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

    def mark_location_sent(self, event_id, participant_id, job_id=None):
        self.updated.append((event_id, participant_id, job_id))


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
    assert participant_repo.updated[0][2] == "location-job-1"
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
        def mark_location_sent(self, event_id, participant_id, job_id=None):
            self.participants = [replace(row, location_sent=True) if row.id == participant_id else row
                                 for row in self.participants]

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


class _FunctionDeadline(BaseException):
    """A runtime kill cannot be caught by the worker's normal exception handler."""


class _Clock:
    def __init__(self):
        self.now = 1000.0
        self.started = self.now

    def monotonic(self):
        return self.now

    def sleep(self, seconds):
        self.now += seconds
        if self.now - self.started >= 60:
            raise _FunctionDeadline()


class _PersistentJobs(_LocationJobRepo):
    def claim_queued(self, job_id):
        if self.job.status != "queued":
            return False
        self.job = replace(self.job, status="running")
        return True

    def update(self, job_id, payload):
        self.job = replace(self.job, **{k: v for k, v in payload.items() if hasattr(self.job, k)})


class _PersistentParticipants(_ParticipantRepo):
    def mark_location_sent(self, event_id, participant_id, job_id=None):
        self.participants = [replace(row, location_sent=True) if row.id == participant_id else row
                             for row in self.participants]


@pytest.mark.parametrize("outcome", ["timeout", "refused"])
def test_slow_provider_leaves_time_to_save_and_resume_without_retrying_unknown_delivery(monkeypatch, outcome):
    from clients import mailersend_client
    mail_module = importlib.import_module("services.communications.mail_service")

    clock = _Clock()
    monkeypatch.setattr(location_module, "time", clock)
    monkeypatch.setattr(location_module.random, "random", lambda: 0.5)
    monkeypatch.setattr(mailersend_client, "time", clock, raising=False)
    monkeypatch.setattr(location_module, "build_location_email_payload", lambda *a, **k: ("s", "t", "h"))
    # Both existing error-log writers otherwise use Firestore, which this offline test must not access.
    monkeypatch.setattr(mailersend_client, "log_external_error", lambda **kwargs: None)
    monkeypatch.setattr(mail_module, "log_external_error", lambda **kwargs: None)
    calls = []

    class SlowClient:
        def __init__(self, api_key, **options):
            self.options = options
            self.emails = self

        def send(self, request):
            calls.append((request, self.options))
            if outcome == "timeout":
                # A slow SDK operation uses its configured HTTP timeout and hidden retry count.
                clock.sleep(self.options.get("timeout", 30) * (1 + self.options.get("max_retries", 3)))
                raise requests.Timeout("Synthetic unknown delivery")
            clock.sleep(5)
            return SimpleNamespace(success=False, status_code=429, data={"message": "Synthetic refusal"})

    class SlowLoad(_EventRepo):
        def get_model(self, event_id):
            clock.sleep(30)
            return super().get_model(event_id)

    monkeypatch.setattr(mail_module, "MailerSendClient", SlowClient)
    people = _PersistentParticipants([
        EventParticipant(id=f"p{n}", event_id="event-1", email=f"n{n}@example.com") for n in range(2)
    ])
    jobs = _PersistentJobs(LocationJob(event_id="event-1", total=2))
    service = LocationService(event_repository=SlowLoad(), participant_repository=people, job_repository=jobs,
                              mail_service_instance=mail_module.MailerSendMailService(
                                  mail_module.MailConfig("synthetic-key", "sender@example.com")),
                              location_event_repository=_EventLocationRepo())
    try:
        service._worker_send_location("j")
    except _FunctionDeadline:
        pass

    assert jobs.job.status == "queued", "The 60 s runtime must not kill the job while it is running"
    assert clock.now - clock.started <= 50
    assert jobs.job.failed_ids == ["p0"]
    assert jobs.job.failed == 1
    if outcome == "timeout":
        assert len(calls) == 1, "An unknown provider result must not be retried automatically"
    assert all(options.get("max_retries") == 0 for _, options in calls)

    # The next invocation must resume with the other participant, not repeat a possibly delivered email.
    clock.started = clock.now
    monkeypatch.setattr(SlowClient, "send", lambda self, request:
                        calls.append((request, self.options)) or SimpleNamespace(success=True, status_code=202, data={}))
    service._worker_send_location("j")
    assert jobs.job.status == "completed"
    assert (jobs.job.sent, jobs.job.failed, jobs.job.total, jobs.job.percent) == (1, 1, 2, 100)
    assert calls[-1][0].to[0].email == "n1@example.com"


@pytest.mark.parametrize("first_outcome", [429, 503, "timeout"])
def test_real_sdk_retries_http_refusals_but_not_unknown_delivery(monkeypatch, first_outcome):
    from mailersend import MailerSendClient
    from clients import mailersend_client
    mail_module = importlib.import_module("services.communications.mail_service")

    clock = _Clock()
    monkeypatch.setattr(location_module, "time", clock)
    monkeypatch.setattr(mailersend_client, "time", clock)
    monkeypatch.setattr(location_module.random, "random", lambda: 0.5)
    monkeypatch.setattr(location_module, "build_location_email_payload", lambda *a, **k: ("s", "t", "h"))
    monkeypatch.setattr(mail_module, "MailerSendClient", MailerSendClient)
    monkeypatch.setattr(mailersend_client, "log_external_error", lambda **kw: pytest.fail("Firestore log attempted"))
    monkeypatch.setattr(mail_module, "log_external_error", lambda **kw: pytest.fail("Firestore log attempted"))
    requests_seen = []

    def transport(session, **kwargs):
        requests_seen.append(kwargs["json"]["to"][0]["email"])
        assert session.adapters["https://"].max_retries.total == 0
        assert 0 < kwargs["timeout"] <= 25
        clock.sleep(1)
        outcome = first_outcome if len(requests_seen) == 1 else 202
        if outcome == "timeout":
            raise requests.Timeout("Synthetic unknown delivery")
        response = requests.Response()
        response.status_code = outcome
        response._content = b'{"message":"Synthetic provider response"}'
        response.headers["x-message-id"] = "synthetic-message"
        return response

    # Keep the real SDK's response parsing and exceptions; replace only its HTTP transport.
    monkeypatch.setattr(requests.Session, "request", transport)
    jobs = _PersistentJobs(LocationJob(event_id="event-1", total=1))
    people = _PersistentParticipants([EventParticipant(id="p0", event_id="event-1", email="n0@example.com")])
    service = LocationService(event_repository=_EventRepo(), participant_repository=people, job_repository=jobs,
                              mail_service_instance=mail_module.MailerSendMailService(
                                  mail_module.MailConfig("synthetic-key", "sender@example.com")),
                              location_event_repository=_EventLocationRepo())
    service._worker_send_location("j")

    assert jobs.job.status == "completed"
    if first_outcome == "timeout":
        assert requests_seen == ["n0@example.com"]
        assert (jobs.job.sent, jobs.job.failed, jobs.job.failed_ids) == (0, 1, ["p0"])
    else:
        assert requests_seen == ["n0@example.com", "n0@example.com"]
        assert (jobs.job.sent, jobs.job.failed, jobs.job.failed_ids) == (1, 0, [])
        assert people.participants[0].location_sent is True


@pytest.mark.parametrize("refusal", [429, 503])
def test_real_http_adapter_preserves_refusal_for_bounded_retry(monkeypatch, refusal):
    from mailersend import MailerSendClient
    from clients import mailersend_client
    mail_module = importlib.import_module("services.communications.mail_service")
    clock = _Clock()
    monkeypatch.setattr(location_module, "time", clock)
    monkeypatch.setattr(mailersend_client, "time", clock)
    monkeypatch.setattr(location_module.random, "random", lambda: 0.5)
    requests_seen = []

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            self.rfile.read(int(self.headers.get("Content-Length", "0")))
            requests_seen.append(self.path)
            self.send_response(refusal if len(requests_seen) == 1 else 202)
            body = b'{"message":"Synthetic response"}'
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    def local_connect(sock, address):
        assert address[0] == "127.0.0.1", "External network forbidden"
        return _SOCKET_CONNECT(sock, address)

    monkeypatch.setattr(socket.socket, "connect", local_connect)
    server = HTTPServer(("127.0.0.1", 0), Handler)
    thread = Thread(target=lambda: server.serve_forever(poll_interval=0.01), daemon=True)
    thread.start()

    def client(api_key, **options):
        result = MailerSendClient(api_key, base_url=f"http://127.0.0.1:{server.server_port}/v1/", **options)
        result.session.trust_env = False
        result.session.request = lambda **kwargs: _SESSION_REQUEST(result.session, **kwargs)
        return result

    monkeypatch.setattr(mail_module, "MailerSendClient", client)
    monkeypatch.setattr(mailersend_client, "log_external_error", lambda **kw: pytest.fail("Firestore log attempted"))
    monkeypatch.setattr(mail_module, "log_external_error", lambda **kw: pytest.fail("Firestore log attempted"))
    service = mail_module.MailerSendMailService(mail_module.MailConfig("synthetic-key", "sender@example.com"))
    try:
        assert location_module._send_with_retry("n0@example.com", "s", "t", "h", service,
                                                deadline=clock.now + 50) is True
        assert requests_seen == ["/v1/email", "/v1/email"]
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=1)

