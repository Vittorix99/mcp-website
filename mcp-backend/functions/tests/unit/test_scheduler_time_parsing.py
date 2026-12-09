"""Cloud Scheduler sends ScheduleTime with microseconds; the SDK must parse it instead of failing the job."""
import datetime as dt

from firebase_functions import scheduler_fn
from flask import Flask, request


def _run_with_header(value):
    seen = {}

    @scheduler_fn.on_schedule(schedule="every day 02:00")
    def job(event: scheduler_fn.ScheduledEvent) -> None:
        seen["time"] = event.schedule_time

    app = Flask(__name__)
    with app.test_request_context("/", method="POST", headers={"X-CloudScheduler-ScheduleTime": value}):
        job(request)
    return seen["time"]


def test_schedule_time_with_microseconds_and_offset_is_parsed():
    parsed = _run_with_header("2026-12-08T18:00:01.402578-08:00")
    assert parsed == dt.datetime(2026, 12, 8, 18, 0, 1, 402578, tzinfo=dt.timezone(dt.timedelta(hours=-8)))


def test_schedule_time_with_z_suffix_is_parsed():
    parsed = _run_with_header("2026-12-09T02:00:00Z")
    assert parsed.utcoffset() == dt.timedelta(0)
    assert (parsed.year, parsed.hour) == (2026, 2)
