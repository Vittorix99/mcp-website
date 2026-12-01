"""Exact admin counters use scoped aggregates, including unlinked legacy rows."""
import json

from flask import Flask, request

from api.admin import events_api
from config.firebase_config import db


def test_admin_event_counts_preserve_legacy_rows_without_reading_registrations(capsys):
    db.document("events/legacy-event").set({"title": "Legacy", "slug": "legacy-slug",
                                           "participantsCount": 999})
    db.document("events/empty-event").set({"title": "Empty", "participantsCount": 999})
    for participant_id, fields in {
        "unlinked": {"name": "Legacy"},
        "member": {"membershipId": "member-1"},
        "wrong-event-field": {"event_id": "empty-event"},
        "empty-document": {},
    }.items():
        db.document(f"participants/legacy-event/participants_event/{participant_id}").set(fields)
    # A same-named subcollection outside the event must not contribute.
    db.document("participants/unlisted-event/participants_event/unrelated").set({})

    app = Flask("admin-event-counts")
    app.add_url_rule("/events", "events", lambda: events_api.admin_get_all_events(request))
    app.add_url_rule("/event", "event", lambda: events_api.admin_get_event_by_id(request))
    app.config["TESTING"] = True
    client = app.test_client()
    client.environ_base["HTTP_AUTHORIZATION"] = "Bearer synthetic-test-admin"

    def get(path, reads, aggregations):
        capsys.readouterr()
        response = client.get(path)
        assert response.status_code == 200, response.get_data(as_text=True)
        records = [json.loads(line) for line in capsys.readouterr().out.splitlines()
                   if '"http_request_completed"' in line]
        assert records[-1]["firestore_reads"] == reads
        assert records[-1]["firestore_aggregations"] == aggregations
        return response.get_json()

    events = get("/events", reads=2, aggregations=2)
    assert {row["id"]: (row["title"], row["participantsCount"]) for row in events} == {
        "legacy-event": ("Legacy", 4), "empty-event": ("Empty", 0)}
    for path in ("/event?id=legacy-event", "/event?slug=legacy-slug"):
        event = get(path, reads=1, aggregations=1)["event"]
        assert (event["id"], event["slug"], event["participantsCount"]) == (
            "legacy-event", "legacy-slug", 4)
    assert get("/event?id=empty-event", reads=1, aggregations=1)["event"]["participantsCount"] == 0
