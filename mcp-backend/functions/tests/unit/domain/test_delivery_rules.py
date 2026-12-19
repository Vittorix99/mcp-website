from datetime import datetime, timedelta, timezone

import pytest

from domain.delivery_rules import (
    CLAIM_EXPIRES_AFTER,
    OMAGGIO,
    TICKET,
    DeliveryMode,
    DeliveryOutcome,
    delivery_refusal,
    effective_status,
    expects_ticket,
)
from models import EventParticipant, PaymentMethod

NOW = datetime(2026, 12, 19, 12, tzinfo=timezone.utc)
OLD = NOW - CLAIM_EXPIRES_AFTER - timedelta(seconds=1)
RECENT = NOW - timedelta(seconds=20)


def refusal(mode, data, kind=TICKET, **options):
    return delivery_refusal(kind, data, mode=mode, now=NOW, **options)


def row(status, at=RECENT, kind=TICKET, **extra):
    return {kind.status_field: status, kind.at_field: at, **extra}


@pytest.mark.parametrize("kind", [TICKET, OMAGGIO])
@pytest.mark.parametrize("data,expected", [
    ({}, None),
    ({"sent": True}, DeliveryOutcome.ALREADY_SENT),
    ({"status": "sending", "at": RECENT}, DeliveryOutcome.IN_PROGRESS),
    ({"status": "sending", "at": OLD}, DeliveryOutcome.UNCERTAIN),
    ({"status": "uncertain", "at": OLD}, DeliveryOutcome.UNCERTAIN),
    ({"status": "failed", "at": RECENT}, None),
    # An edit form opened earlier wrote the flag back to false.
    ({"status": "sent", "at": OLD, "sent": False}, DeliveryOutcome.ALREADY_SENT),
])
def test_pending_mode(kind, data, expected):
    names = {"sent": kind.sent_field, "status": kind.status_field, "at": kind.at_field}
    assert refusal(DeliveryMode.PENDING, {names[k]: v for k, v in data.items()}, kind) is expected


def test_old_started_flag_without_an_outcome_is_uncertain_however_old_it_is():
    data = {"ticket_delivery_started": True, "ticket_sent": False}
    assert refusal(DeliveryMode.PENDING, data) is DeliveryOutcome.UNCERTAIN
    assert effective_status(TICKET, data, NOW) == "uncertain"
    assert refusal(DeliveryMode.RESEND, data, requested_at=NOW) is None
    assert refusal(DeliveryMode.AUTOMATIC, data) is DeliveryOutcome.ALREADY_SENT
    assert effective_status(TICKET, {**data, "ticket_sent": True}, NOW) is None
    assert refusal(DeliveryMode.PENDING, {**data, "ticket_delivery_status": "failed"}) is None


@pytest.mark.parametrize("status", ["sent", "uncertain"])
def test_explicit_resend_repeats_the_past_but_not_an_overlapping_delivery(status):
    before, after = RECENT - timedelta(seconds=1), RECENT + timedelta(seconds=1)
    data = row(status, ticket_sent=True)
    assert refusal(DeliveryMode.RESEND, data, requested_at=after) is None
    assert refusal(DeliveryMode.RESEND, data, requested_at=before) is DeliveryOutcome.IN_PROGRESS


def test_explicit_resend_waits_for_a_running_delivery_and_may_follow_a_refused_one():
    assert refusal(DeliveryMode.RESEND, row("sending")) is DeliveryOutcome.IN_PROGRESS
    assert refusal(DeliveryMode.RESEND, row("sending", OLD), requested_at=NOW) is None
    assert refusal(DeliveryMode.RESEND, row("failed"), requested_at=OLD) is None


def test_expired_claim_reads_as_uncertain():
    assert effective_status(TICKET, row("sending"), NOW) == "sending"
    assert effective_status(TICKET, row("sending", OLD), NOW) == "uncertain"
    assert effective_status(TICKET, {}, NOW) is None


@pytest.mark.parametrize("fields,expected", [
    ({}, True),
    ({"ticket_sent": True}, False),
    ({"send_ticket_on_create": False}, False),
    ({"payment_method": PaymentMethod.OMAGGIO}, False),
])
def test_tickets_still_to_send_follow_the_admin_badge(fields, expected):
    assert expects_ticket(EventParticipant(**{"send_ticket_on_create": True, **fields})) is expected
