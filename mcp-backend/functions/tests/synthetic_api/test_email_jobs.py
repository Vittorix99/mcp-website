"""Background omaggio and ticket jobs on the demo emulator: exclusive start, atomic claims, no double sends."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from io import BytesIO
from threading import Barrier, Event as Signal
from types import SimpleNamespace

import pytest
from flask import request

from config.firebase_config import db
from dto.participant_api import SendLocationToAllRequestDTO
from errors.service_errors import ConflictError
from models import EventParticipant, PaymentMethod
from repositories.participant_repository import ParticipantRepository
from services.communications.mail_service import MailDeliveryUnknownError
from services.events import email_jobs_service, location_service
from services.events.email_jobs_service import EmailJobsService
from services.events.location_service import LocationService
from services.events.participants_service import ParticipantsService
from services.events.ticket_service import TicketService
from triggers import jobs_trigger


class Mail:
    def __init__(self):
        self.messages = []
        self.on_send = lambda message: True

    def send(self, message):
        self.messages.append(message)
        return self.on_send(message)

    def count(self, name):
        return sum(m.to_email == f"{name}@example.com" for m in self.messages)


@pytest.fixture
def env(http, sample, monkeypatch):
    from api.admin import participants_api

    monkeypatch.setattr(email_jobs_service, "LOCATION_MIN_INTERVAL", 0)
    monkeypatch.setattr(location_service, "LOCATION_MIN_INTERVAL", 0)
    mail = Mail()
    documents = SimpleNamespace(create_ticket_document=lambda person, event, path: SimpleNamespace(
        storage_path=path, public_url="https://stub.invalid/ticket.pdf", buffer=BytesIO(b"PDF-STUB")))
    tickets = TicketService(documents_service=documents, mail_service_instance=mail)
    jobs = EmailJobsService(ticket_service=tickets, mail_service_instance=mail)
    people = ParticipantsService(ticket_service=tickets, mail_service_instance=mail)
    monkeypatch.setattr(participants_api, "email_jobs_service", jobs)
    monkeypatch.setattr(participants_api, "participants_service", people)
    monkeypatch.setattr(jobs_trigger, "email_jobs_service", jobs)
    for path, handler in (("/omaggio", "send_omaggio_emails"), ("/ticket", "send_ticket"),
                          ("/people", "get_participants_by_event")):
        http.application.add_url_rule(path, f"email-jobs{path}",
                                      lambda handler=handler: getattr(participants_api, handler)(request),
                                      methods=["POST"])

    def add(name, omaggio=True, **fields):
        row = EventParticipant(event_id=sample.event.id, name=name, surname="Prova", email=f"{name}@example.com",
                               birthdate="10-01-1985", price=0 if omaggio else 20,
                               payment_method=PaymentMethod.OMAGGIO if omaggio else PaymentMethod.CASH)
        ref = db.document(f"participants/{sample.event.id}/participants_event/{name}")
        ref.set({**row.to_firestore(), **fields})
        return ref

    def post(path, **body):
        return http.post(path, json={"eventId": sample.event.id, **body})

    def deliver(job_id):
        """What Firestore does for every write of the job document."""
        event = SimpleNamespace(params={"jobId": job_id}, data=SimpleNamespace(after=SimpleNamespace(
            to_dict=lambda: db.document(f"location_jobs/{job_id}").get().to_dict())))
        jobs_trigger.process_send_location_job.__wrapped__(event)
        return db.document(f"location_jobs/{job_id}").get().to_dict()

    return SimpleNamespace(event_id=sample.event.id, mail=mail, jobs=jobs, people=people, add=add, post=post,
                           deliver=deliver)


def test_background_omaggio_contract_and_result(env):
    refs = [env.add(name) for name in ("uno", "due")]
    env.add("pagante", omaggio=False)
    response = env.post("/omaggio", entryTime="21:30", background=True)
    body = response.get_json()
    assert response.status_code == 202, body
    assert body == {"message": "Job queued", "jobId": body["jobId"], "jobCollection": "location_jobs",
                    "total": 2, "status": "queued"}
    job = env.deliver(body["jobId"])
    assert (job["type"], job["status"], job["sent"], job["remaining"], job["percent"]) == (
        "send_omaggio", "completed", 2, 0, 100)
    assert all(ref.get().to_dict()["omaggio_email_sent"] is True for ref in refs)
    assert all(m.category == "omaggio" and m.attachment.content == b"PDF-STUB" for m in env.mail.messages)
    assert env.mail.count("pagante") == 0


def test_background_tickets_contract_and_old_started_flag(env):
    sender = env.add("nuovo", omaggio=False)
    old = env.add("vecchio", omaggio=False, ticket_delivery_started=True)
    env.add("omaggio")
    env.add("senzainvio", omaggio=False, send_ticket_on_create=False)
    response = env.post("/ticket", background=True, allPending=True)
    body = response.get_json()
    assert (response.status_code, body["total"], body["jobCollection"]) == (202, 2, "location_jobs"), body
    job = env.deliver(body["jobId"])
    assert (job["type"], job["sent"], job["uncertain"], job["uncertain_ids"]) == ("send_ticket", 1, 1, ["vecchio"])
    assert sender.get().to_dict()["ticket_sent"] is True
    assert old.get().to_dict().get("ticket_sent") is False
    assert env.mail.count("omaggio") == env.mail.count("senzainvio") == env.mail.count("vecchio") == 0


def test_old_started_flag_is_shown_uncertain_and_sent_only_one_person_at_a_time(env):
    old = env.add("vecchio", omaggio=False, ticket_delivery_started=True)
    assert env.post("/people").get_json()[0]["ticket_delivery_status"] == "uncertain"
    job_id = env.post("/ticket", background=True, participantIds=["vecchio"]).get_json()["jobId"]
    assert env.deliver(job_id)["uncertain_ids"] == ["vecchio"]
    repo = ParticipantRepository()
    edited = repo.get(env.event_id, "vecchio")
    edited.riduzione, edited.ticket_delivery_started = True, False
    repo.update_from_model(env.event_id, "vecchio", edited)
    assert old.get().to_dict()["ticket_delivery_started"] is True and env.mail.count("vecchio") == 0
    assert env.post("/ticket", participantId="vecchio").status_code == 200
    assert env.mail.count("vecchio") == 1 and old.get().to_dict()["ticket_sent"] is True


def test_single_ticket_contract_is_unchanged_and_ignores_the_old_flag(env):
    ref = env.add("vecchio", omaggio=False, ticket_delivery_started=True)
    response = env.post("/ticket", participantId="vecchio")
    assert (response.status_code, response.get_json()) == (
        200, {"id": "vecchio", "message": "Ticket inviato con successo"})
    assert ref.get().to_dict()["ticket_sent"] is True
    assert env.post("/ticket", participantId="vecchio").status_code == 200  # explicit resend
    assert env.mail.count("vecchio") == 2


@pytest.mark.parametrize("body", [{}, {"background": True}, {"background": True, "participantIds": []},
                                  {"background": True, "participantId": "a"}])
def test_ticket_request_without_clear_recipients_is_rejected(env, body):
    env.add("a", omaggio=False)
    assert env.post("/ticket", **body).status_code == 400
    assert list(db.collection("location_jobs").stream()) == []


def test_simultaneous_starts_create_one_job(env):
    env.add("uno")
    ready = Barrier(4, timeout=10)

    def start():
        ready.wait()
        from dto.participant_api import SendOmaggioEmailsRequestDTO
        try:
            return env.jobs.start_omaggio_job(
                SendOmaggioEmailsRequestDTO(event_id=env.event_id, background=True)).job_id
        except ConflictError:
            return None

    with ThreadPoolExecutor(max_workers=4) as pool:
        ids = {future.result(timeout=60) for future in [pool.submit(start) for _ in range(4)]} - {None}
    assert len(ids) == 1
    assert [doc.id for doc in db.collection("location_jobs").stream()] == list(ids)


def test_active_job_is_returned_only_when_it_covers_the_request(env):
    for name in ("uno", "due", "tre"):
        env.add(name, omaggio=False)
    first = env.post("/ticket", background=True, participantIds=["uno", "due"]).get_json()
    again = env.post("/ticket", background=True, participantIds=["due"])
    assert (again.status_code, again.get_json()["jobId"]) == (202, first["jobId"])
    other = env.post("/ticket", background=True, participantIds=["tre"])
    assert other.status_code == 409, "The third person must not be dropped silently"
    db.document(f"location_jobs/{first['jobId']}").update({"status": "running"})
    running = env.post("/ticket", background=True, participantIds=["uno"]).get_json()
    assert (running["jobId"], running["status"], running["message"]) == (
        first["jobId"], "running", "Job already running")


def test_running_job_that_already_failed_someone_does_not_cover_a_retry(env):
    for name in ("uno", "due"):
        env.add(name, omaggio=False)
    first = env.post("/ticket", background=True, participantIds=["uno", "due"]).get_json()["jobId"]
    db.document(f"location_jobs/{first}").update({"status": "running", "cursor": 1, "failed_ids": ["uno"]})
    assert env.post("/ticket", background=True, participantIds=["uno"]).status_code == 409
    assert env.post("/ticket", background=True, participantIds=["due"]).get_json()["jobId"] == first


@pytest.mark.parametrize("status", ["running", "queued"])
def test_job_silent_for_two_minutes_is_interrupted_and_replaced(env, status):
    env.add("uno")
    first = env.post("/omaggio", background=True).get_json()["jobId"]
    ref = db.document(f"location_jobs/{first}")
    ref.update({"status": status, "updated_at": datetime.now(timezone.utc) - timedelta(minutes=3)})
    second = env.post("/omaggio", background=True).get_json()["jobId"]
    assert second != first
    old = ref.get().to_dict()
    assert (old["status"], old["interrupted"], old["remaining"]) == ("failed", True, 1)
    env.deliver(first)  # a late event of the old job
    assert env.mail.count("uno") == 0
    assert env.deliver(second)["sent"] == 1 and env.mail.count("uno") == 1


def test_late_worker_cannot_send_on_or_overwrite_a_replaced_job(env):
    for name in ("uno", "due"):
        env.add(name)
    first = env.post("/omaggio", background=True).get_json()["jobId"]
    ref = db.document(f"location_jobs/{first}")
    started = []

    def replace_the_job(message):
        ref.update({"updated_at": datetime.now(timezone.utc) - timedelta(minutes=3)})
        started.append(env.post("/omaggio", background=True).get_json()["jobId"])
        return True

    env.mail.on_send = replace_the_job
    old = env.deliver(first)
    assert (old["status"], old["interrupted"], old["sent"], old["cursor"]) == ("failed", True, 0, 0)
    assert len(env.mail.messages) == 1 and started[0] != first
    env.mail.on_send = lambda message: True
    env.deliver(started[0])
    assert env.mail.count("uno") == env.mail.count("due") == 1


def test_redelivered_and_concurrent_events_run_the_job_once(env):
    names = ["uno", "due", "tre"]
    for name in names:
        env.add(name)
    job_id = env.post("/omaggio", background=True).get_json()["jobId"]
    with ThreadPoolExecutor(max_workers=3) as pool:
        for future in [pool.submit(env.deliver, job_id) for _ in range(3)]:
            future.result(timeout=60)
    env.deliver(job_id)
    assert [env.mail.count(name) for name in names] == [1, 1, 1]


def test_job_and_synchronous_bulk_overlapping_send_once(env):
    names = ["uno", "due", "tre", "quattro"]
    for name in names:
        env.add(name)
    job_id = env.post("/omaggio", background=True).get_json()["jobId"]
    from dto.participant_api import SendOmaggioEmailsRequestDTO
    with ThreadPoolExecutor(max_workers=2) as pool:
        job = pool.submit(env.deliver, job_id)
        direct = pool.submit(env.people.send_omaggio_emails, SendOmaggioEmailsRequestDTO(event_id=env.event_id))
        job.result(timeout=60), direct.result(timeout=60)
    assert [env.mail.count(name) for name in names] == [1, 1, 1, 1]


@pytest.mark.parametrize("path,omaggio,body", [
    ("/ticket", False, {}), ("/omaggio", True, {"skipAlreadySent": False}), ("/omaggio", True, {})])
def test_retry_during_a_running_single_send_is_not_a_second_email(env, path, omaggio, body):
    env.add("uno", omaggio=omaggio)
    sending, release = Signal(), Signal()

    def slow(message):
        sending.set()
        assert release.wait(20)
        return True

    env.mail.on_send = slow
    from dto.participant_api import SendOmaggioEmailsRequestDTO

    def first_send():
        if omaggio:
            env.people.send_omaggio_emails(SendOmaggioEmailsRequestDTO(event_id=env.event_id, participant_id="uno"))
        else:
            env.people.send_ticket(env.event_id, "uno")

    with ThreadPoolExecutor(max_workers=1) as pool:
        first = pool.submit(first_send)
        assert sending.wait(20)
        retry = env.post(path, participantId="uno", **body)
        release.set()
        first.result(timeout=20)
    if omaggio:
        assert retry.get_json() == {"sent": 0, "failed": 0, "skipped": 1, "total": 1, "mode": "single"}
    else:
        assert retry.status_code == 409
    assert env.mail.count("uno") == 1


def test_resend_prepared_while_the_first_send_finished_is_not_a_second_email(env):
    env.add("uno", omaggio=False)
    render = env.people.ticket_service.documents_service.create_ticket_document
    nested = []

    def render_while_another_request_sends(*args):
        if not nested:
            nested.append(True)
            assert env.post("/ticket", participantId="uno").status_code == 200
        return render(*args)

    env.people.ticket_service.documents_service.create_ticket_document = render_while_another_request_sends
    assert env.post("/ticket", participantId="uno").status_code == 409
    assert env.mail.count("uno") == 1


def test_uncertain_omaggio_needs_an_explicit_resend(env):
    ref = env.add("uno")

    def unknown(message):
        assert message.at_most_once and message.deadline
        raise MailDeliveryUnknownError("timeout")

    env.mail.on_send = unknown
    counters = {"sent": 0, "failed": 1, "skipped": 0, "total": 1, "mode": "bulk"}
    assert env.post("/omaggio").get_json() == counters
    assert ref.get().to_dict()["omaggio_delivery_status"] == "uncertain"
    assert env.post("/people").get_json()[0]["omaggio_delivery_status"] == "uncertain"

    env.mail.on_send = lambda message: True
    assert env.post("/omaggio").get_json() == counters
    assert env.deliver(env.post("/omaggio", background=True).get_json()["jobId"])["uncertain_ids"] == ["uno"]
    assert env.mail.count("uno") == 1
    resend = env.post("/omaggio", participantId="uno", skipAlreadySent=False).get_json()
    assert resend == {"sent": 1, "failed": 0, "skipped": 0, "total": 1, "mode": "single"}
    assert env.mail.count("uno") == 2 and ref.get().to_dict()["omaggio_email_sent"] is True


def test_location_and_omaggio_jobs_of_one_event_run_together(env):
    names = ["uno", "due", "tre"]
    refs = [env.add(name) for name in names]
    location_mail = Mail()
    location = LocationService(mail_service_instance=location_mail)
    location_id = location.start_send_location_job(
        SendLocationToAllRequestDTO(event_id=env.event_id, address="Via Prova")).job_id
    omaggio_id = env.post("/omaggio", background=True).get_json()["jobId"]
    assert location_id != omaggio_id

    # The whole omaggio job runs after the location job has read the participants.
    def run_omaggi_once(message):
        if len(location_mail.messages) == 1:
            env.deliver(omaggio_id)
        return True

    location_mail.on_send = run_omaggi_once
    location._worker_send_location(location_id)

    states = {i: db.document(f"location_jobs/{i}").get().to_dict() for i in (location_id, omaggio_id)}
    assert [(s["status"], s["sent"]) for s in states.values()] == [("completed", 3), ("completed", 3)]
    for name, ref in zip(names, refs):
        data = ref.get().to_dict()
        assert (data["location_sent"], data["omaggio_email_sent"]) == (True, True)
        assert (env.mail.count(name), location_mail.count(name)) == (1, 1)


def test_admin_edit_never_overwrites_a_running_claim(env):
    ref = env.add("uno")
    repo = ParticipantRepository()
    stale = repo.get(env.event_id, "uno")
    ref.update({"omaggio_delivery_status": "sending", "omaggio_delivery_at": datetime.now(timezone.utc)})
    del stale._version
    stale.riduzione = True
    repo.update_from_model(env.event_id, "uno", stale)
    data = ref.get().to_dict()
    assert data["riduzione"] is True and data["omaggio_delivery_status"] == "sending"
