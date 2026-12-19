"""Bulk email worker with in-memory persistence and a controlled clock; no provider, PDF or Firestore."""
from dataclasses import replace
from datetime import datetime, timezone
from io import BytesIO
from types import SimpleNamespace

import pytest

from domain.delivery_rules import (
    CLAIM_EXPIRES_AFTER,
    OMAGGIO,
    DeliveryMode,
    DeliveryOutcome,
    delivery_refusal,
)
from dto.participant_api import SendOmaggioEmailsRequestDTO, SendTicketsJobRequestDTO
from errors.service_errors import NotFoundError
from models import EmailJob, Event, EventParticipant, PaymentMethod
from services.communications.mail_service import EmailMessage, MailDeliveryUnknownError
from services.events import delivery, email_jobs_service
from services.events.email_jobs_service import EmailJobsService


class Killed(BaseException):
    """The runtime stops the instance: no handler of the worker runs."""


class Clock:
    def __init__(self):
        self.now = 1000.0

    def monotonic(self):
        return self.now

    def sleep(self, seconds):
        self.now += seconds


class People:
    def __init__(self, *people):
        self.rows = {p.id: p for p in people}
        self.fail_marking = False

    def stream(self, event_id):
        return iter(list(self.rows.values()))

    def get(self, event_id, participant_id):
        return self.rows.get(participant_id)

    def change(self, participant_id, **fields):
        self.rows[participant_id] = replace(self.rows[participant_id], **fields)

    def claim_delivery(self, event_id, participant_id, kind, *, mode, requested_at=None):
        now = datetime.now(timezone.utc)
        refusal = delivery_refusal(kind, self.rows[participant_id].to_firestore(), mode=mode, now=now,
                                   requested_at=requested_at)
        if refusal is None:
            self.change(participant_id, **{kind.status_field: "sending", kind.at_field: now})
        return refusal

    def settle_delivery(self, event_id, participant_id, kind, outcome):
        if self.fail_marking:
            raise OSError("synthetic persistence failure")
        self.change(participant_id, **{kind.status_field: outcome.value,
                                       kind.at_field: datetime.now(timezone.utc)})

    def mark_omaggio_email_sent(self, event_id, participant_id):
        from domain.delivery_rules import OMAGGIO
        self.settle_delivery(event_id, participant_id, OMAGGIO, DeliveryOutcome.SENT)
        self.change(participant_id, omaggio_email_sent=True)

    def update_ticket_delivery(self, event_id, participant_id, pdf_url, sent):
        from domain.delivery_rules import TICKET
        self.settle_delivery(event_id, participant_id, TICKET, DeliveryOutcome.SENT)
        self.change(participant_id, ticket_sent=True)


class Jobs:
    def __init__(self):
        self.job = None

    def start_exclusive(self, job, *, stale_after):
        self.job = job
        return "job-1", job

    def claim_queued(self, job_id):
        if self.job.status != "queued":
            return False
        self.job = replace(self.job, status="running")
        return True

    def get_model(self, job_id):
        return self.job

    def update_running(self, job_id, changes):
        if self.job.status != "running":
            return False
        self.job = replace(self.job, **changes)
        return True

    def supersede(self):
        self.job = replace(self.job, status="failed", interrupted=True)


class Mail:
    """Answers per address: True, False, or an exception to raise."""
    def __init__(self, **answers):
        self.answers = answers
        self.sent = []

    def send(self, message):
        name = message.to_email.split("@")[0]
        self.sent.append(name)
        answer = self.answers.get(name, True)
        if isinstance(answer, BaseException):
            raise answer
        return answer


def person(name, omaggio=True, **fields):
    return EventParticipant(**{"id": name, "event_id": "e1", "name": name, "email": f"{name}@example.com",
                               "payment_method": PaymentMethod.OMAGGIO if omaggio else PaymentMethod.CASH,
                               **fields})


@pytest.fixture
def clock(monkeypatch):
    clock = Clock()
    monkeypatch.setattr(delivery, "time", clock)
    monkeypatch.setattr(email_jobs_service, "time", clock)
    return clock


@pytest.fixture
def build(clock):
    def build(*people, mail=None, render_seconds=0):
        def render(ticket, event, path):
            clock.sleep(render_seconds)
            return SimpleNamespace(storage_path=path, public_url="https://stub.invalid/t.pdf", buffer=BytesIO(b"PDF"))

        from services.events.ticket_service import TicketService
        events = SimpleNamespace(get_model=lambda event_id: Event(id="e1", title="Evento", date="01-01-2027")
                                 if event_id == "e1" else None)
        repo, jobs, mail = People(*people), Jobs(), mail or Mail()
        tickets = TicketService(documents_service=SimpleNamespace(create_ticket_document=render),
                                event_repository=events, participant_repository=repo,
                                message_repository=SimpleNamespace(), mail_service_instance=mail)
        service = EmailJobsService(event_repository=events, participant_repository=repo, job_repository=jobs,
                                   location_repository=SimpleNamespace(get=lambda event_id: None),
                                   ticket_service=tickets, mail_service_instance=mail)
        return SimpleNamespace(service=service, people=repo, jobs=jobs, mail=mail)
    return build


def omaggio(**fields):
    return SendOmaggioEmailsRequestDTO(event_id="e1", background=True, **fields)


def tickets(**fields):
    return SendTicketsJobRequestDTO(event_id="e1", background=True, **fields)


def counters(job):
    return job.sent, job.failed, job.skipped, job.uncertain, job.remaining


def test_omaggio_job_sends_only_to_omaggi_not_sent_yet(build):
    env = build(person("a"), person("b", omaggio_email_sent=True), person("c", email=""), person("d", omaggio=False))
    response = env.service.start_omaggio_job(omaggio(entry_time="22:00"))
    assert response.to_payload() == {"message": "Job queued", "jobId": "job-1", "jobCollection": "location_jobs",
                                     "total": 2, "status": "queued"}
    env.service.run("job-1")
    job = env.jobs.job
    assert env.mail.sent == ["a"]
    assert (job.status, job.percent, counters(job), job.failed_ids) == ("completed", 100, (1, 1, 0, 0, 0), ["c"])
    assert env.people.rows["a"].omaggio_email_sent is True


def test_job_document_holds_ids_and_no_personal_data(build):
    env = build(person("a", surname="Cognome", phone="+390000000000"), mail=Mail(a=RuntimeError("to a@example.com")))
    env.service.start_omaggio_job(omaggio())
    env.service.run("job-1")
    stored = str(env.jobs.job.to_firestore(include_none=True))
    assert "@" not in stored and "Cognome" not in stored and "+39" not in stored


def test_pending_ticket_job_uses_the_admin_rule_and_never_omaggi(build):
    env = build(person("a", omaggio=False), person("gift"), person("sent", omaggio=False, ticket_sent=True),
                person("skip", omaggio=False, send_ticket_on_create=False))
    assert env.service.start_ticket_job(tickets(all_pending=True)).total == 1
    env.service.run("job-1")
    assert env.mail.sent == ["a"]


def test_listed_ticket_job_reports_everyone_it_did_not_send_to(build):
    env = build(person("a", omaggio=False), person("gift"), person("sent", omaggio=False, ticket_sent=True))
    env.service.start_ticket_job(tickets(participant_ids=["a", "a", "gift", "sent", "gone"]))
    env.service.run("job-1")
    assert env.mail.sent == ["a"]
    assert (env.jobs.job.total, counters(env.jobs.job), env.jobs.job.failed_ids) == (4, (1, 1, 2, 0, 0), ["gone"])


def test_a_redelivered_event_does_not_run_the_job_again(build):
    env = build(person("a"))
    env.service.start_omaggio_job(omaggio())
    env.service.run("job-1")
    env.service.run("job-1")
    assert env.mail.sent == ["a"]


def test_long_job_continues_in_batches_until_everyone_is_handled(build):
    names = [f"p{n}" for n in range(9)]
    env = build(*map(person, names), render_seconds=10, mail=Mail(p1=False))
    env.service.start_omaggio_job(omaggio())
    remaining = []
    while not remaining or env.jobs.job.status == "queued":
        env.service.run("job-1")
        remaining.append(env.jobs.job.remaining)
    assert remaining == sorted(remaining, reverse=True) and len(remaining) > 1
    assert env.jobs.job.status == "completed"
    assert counters(env.jobs.job) == (8, 1, 0, 0, 0)
    assert [name for name in dict.fromkeys(env.mail.sent)] == names
    assert all(env.mail.sent.count(name) == 1 for name in names if name != "p1")


@pytest.mark.parametrize("render_seconds", [42, 48])
def test_a_batch_never_claims_anyone_without_time_for_the_provider(build, clock, render_seconds):
    env = build(person("a"), render_seconds=render_seconds)
    env.service.start_omaggio_job(omaggio())
    env.service.run("job-1")
    assert env.mail.sent == [] and env.jobs.job.status == "queued"
    assert env.people.rows["a"].omaggio_delivery_status is None
    # It cannot re-queue itself forever: it stops and reports who was not reached.
    env.service.run("job-1")
    env.service.run("job-1")
    assert (env.jobs.job.status, env.jobs.job.remaining) == ("failed", 1)


def test_uncertain_outcome_is_recorded_and_not_retried(build):
    env = build(person("a"), person("b"), mail=Mail(a=MailDeliveryUnknownError("timeout")))
    env.service.start_omaggio_job(omaggio())
    env.service.run("job-1")
    assert counters(env.jobs.job) == (1, 0, 0, 1, 0) and env.jobs.job.uncertain_ids == ["a"]
    assert env.people.rows["a"].omaggio_delivery_status == "uncertain"

    env.mail.answers.clear()
    assert env.service.start_omaggio_job(omaggio()).total == 1
    env.service.run("job-1")
    assert env.mail.sent == ["a", "b"] and env.jobs.job.uncertain_ids == ["a"]

    env.service.start_omaggio_job(omaggio(participant_id="a", skip_already_sent=False))
    env.service.run("job-1")
    assert env.mail.sent == ["a", "b", "a"] and env.people.rows["a"].omaggio_email_sent is True


def test_definite_refusal_releases_the_claim_for_the_next_job(build):
    env = build(person("a"), mail=Mail(a=False))
    env.service.start_omaggio_job(omaggio())
    env.service.run("job-1")
    assert (env.jobs.job.failed_ids, env.people.rows["a"].omaggio_delivery_status) == (["a"], "failed")
    env.mail.answers.clear()
    env.service.start_omaggio_job(omaggio())
    env.service.run("job-1")
    assert env.people.rows["a"].omaggio_email_sent is True


def test_instance_killed_during_the_provider_call_leaves_an_uncertain_delivery(build):
    env = build(person("a"), person("b"), mail=Mail(a=Killed()))
    env.service.start_omaggio_job(omaggio())
    with pytest.raises(Killed):
        env.service.run("job-1")
    assert (env.jobs.job.status, env.jobs.job.remaining) == ("running", 2)

    env.mail.answers.clear()
    env.people.change("a", omaggio_delivery_at=datetime.now(timezone.utc) - CLAIM_EXPIRES_AFTER * 2)
    env.service.start_omaggio_job(omaggio())
    env.service.run("job-1")
    assert env.mail.sent == ["a", "b"]
    assert counters(env.jobs.job) == (1, 0, 0, 1, 0) and env.jobs.job.uncertain_ids == ["a"]


def test_sent_but_not_recorded_is_uncertain_and_not_sent_again(build):
    env = build(person("a"))
    env.people.fail_marking = True
    env.service.start_omaggio_job(omaggio())
    env.service.run("job-1")
    assert env.jobs.job.uncertain_ids == ["a"]
    env.service.start_omaggio_job(omaggio())
    env.service.run("job-1")
    assert env.mail.sent == ["a"]


def test_silent_provider_stops_the_job_before_everybody_is_uncertain(build):
    unknown = MailDeliveryUnknownError("timeout")
    env = build(*map(person, "abcdef"), mail=Mail(**{name: unknown for name in "abcdef"}))
    env.service.start_omaggio_job(omaggio())
    env.service.run("job-1")
    assert env.mail.sent == ["a", "b", "c"]
    assert (env.jobs.job.status, env.jobs.job.uncertain, env.jobs.job.remaining) == ("failed", 3, 3)
    assert env.people.rows["d"].omaggio_delivery_status is None


def test_slow_silent_provider_is_counted_across_batches(build, clock):
    class Hung(Mail):
        def send(self, message):
            clock.sleep((message.deadline - clock.monotonic()) / 2)
            self.sent.append(message.to_email)
            raise MailDeliveryUnknownError("read timeout")

    env = build(*map(person, "abcdefgh"), mail=Hung())
    env.service.start_omaggio_job(omaggio())
    batches = 0
    while env.jobs.job.status == "queued":
        env.service.run("job-1")
        batches += 1
    assert batches > 1 and len(env.mail.sent) == 3
    assert (env.jobs.job.status, env.jobs.job.uncertain, env.jobs.job.remaining) == ("failed", 3, 5)


def test_an_answer_from_the_provider_restarts_the_unknown_count(build):
    unknown = MailDeliveryUnknownError("timeout")
    env = build(*map(person, "abcdef"), mail=Mail(a=unknown, b=unknown, d=unknown, e=unknown))
    env.service.start_omaggio_job(omaggio())
    env.service.run("job-1")
    assert (env.jobs.job.status, env.jobs.job.uncertain, env.jobs.job.sent) == ("completed", 4, 2)


@pytest.mark.parametrize("during", ["send", "render"])
def test_a_superseded_worker_stops_sending_and_leaves_the_job_alone(build, during):
    env = build(*map(person, "abc"))
    if during == "send":
        send = env.mail.send
        env.mail.send = lambda message: (send(message), env.jobs.supersede())[0]
    else:
        get = env.people.get
        env.people.get = lambda event_id, pid: (env.jobs.supersede() if pid == "b" else None) or get(event_id, pid)
    env.service.start_omaggio_job(omaggio())
    env.service.run("job-1")
    assert env.mail.sent == ["a"]
    assert (env.jobs.job.status, env.jobs.job.interrupted) == ("failed", True)
    assert env.jobs.job.sent == (0 if during == "send" else 1)
    # What did go out is recorded on the person, so the new job skips it.
    assert env.people.rows["a"].omaggio_email_sent is True


def test_a_delivery_running_elsewhere_is_not_reported_as_needing_a_resend(build):
    env = build(person("a", omaggio_delivery_status="sending", omaggio_delivery_at=datetime.now(timezone.utc)))
    env.service.start_omaggio_job(omaggio())
    env.service.run("job-1")
    job = env.jobs.job
    assert (job.in_progress, job.in_progress_ids, job.uncertain, job.uncertain_ids) == (1, ["a"], 0, [])
    assert env.mail.sent == []


def test_an_omaggio_without_its_ticket_is_not_sent(build):
    env = build(person("a"), person("b"))
    render = env.service.ticket_service.documents_service.create_ticket_document

    def broken(ticket, event, path):
        if ticket["id"] == "a":
            raise RuntimeError("synthetic PDF failure")
        return render(ticket, event, path)

    env.service.ticket_service.documents_service.create_ticket_document = broken
    env.service.start_omaggio_job(omaggio())
    env.service.run("job-1")
    assert env.mail.sent == ["b"] and env.jobs.job.failed_ids == ["a"]
    assert env.people.rows["a"].omaggio_email_sent is False
    assert env.people.rows["a"].omaggio_delivery_status is None


def test_one_broken_ticket_does_not_stop_the_others(build):
    env = build(person("a", omaggio=False), person("b", omaggio=False))
    render = env.service.ticket_service.documents_service.create_ticket_document

    def broken(ticket, event, path):
        if ticket["id"] == "a":
            raise RuntimeError("synthetic PDF failure")
        return render(ticket, event, path)

    env.service.ticket_service.documents_service.create_ticket_document = broken
    env.service.start_ticket_job(tickets(all_pending=True))
    env.service.run("job-1")
    assert env.mail.sent == ["b"] and env.jobs.job.failed_ids == ["a"]
    assert env.people.rows["a"].ticket_delivery_status is None


def test_start_rejects_unknown_event_and_non_omaggio(build):
    env = build(person("a", omaggio=False))
    with pytest.raises(NotFoundError):
        env.service.start_omaggio_job(SendOmaggioEmailsRequestDTO(event_id="nope", background=True))
    with pytest.raises(NotFoundError):
        env.service.start_omaggio_job(omaggio(participant_id="a"))


@pytest.mark.parametrize("fields", [{}, {"participantIds": []}, {"participantIds": [""]},
                                    {"participantIds": ["a"], "allPending": True}, {"allPending": False}])
def test_ticket_job_needs_explicit_recipients(fields):
    with pytest.raises(ValueError):
        SendTicketsJobRequestDTO.model_validate({"eventId": "e1", "background": True, **fields})


def test_background_resend_is_for_one_person_only():
    with pytest.raises(ValueError):
        omaggio(skip_already_sent=False)


@pytest.mark.parametrize("answer, outcome", [(False, "failed"), (MailDeliveryUnknownError(), "uncertain")])
def test_a_single_send_that_fails_reaches_the_admin_error_log_without_the_address(monkeypatch, answer, outcome):
    logged = []
    monkeypatch.setattr(delivery, "log_external_error", lambda **entry: logged.append(entry))
    repo = People(person("ada"))

    delivery.deliver_once(
        EmailMessage(to_email="ada@example.com", subject="s", text_content="t"), kind=OMAGGIO, event_id="e1",
        participant_id="ada", repository=repo, mail=Mail(ada=answer), mode=DeliveryMode.PENDING,
        record_sent=lambda: None)

    assert [entry["message"] for entry in logged] == [f"omaggio email {outcome}"]
    assert "@" not in str(logged)


def test_a_failed_claim_never_marks_a_job_another_invocation_may_be_running(build):
    env = build(person("ada"))
    env.service.start_omaggio_job(omaggio())
    env.jobs.job = replace(env.jobs.job, status="running")

    def contended(job_id):
        raise OSError("synthetic transaction contention")
    env.jobs.claim_queued = contended

    with pytest.raises(OSError):
        env.service.run("job-1")
    assert (env.jobs.job.status, env.mail.sent) == ("running", [])
