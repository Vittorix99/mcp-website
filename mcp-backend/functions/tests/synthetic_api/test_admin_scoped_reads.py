"""Real Firestore queries: legacy event links, stable payload, and bounded document reads."""
import json
from flask import Flask, request
from api.admin import purchases_api
from config.firebase_config import db


def test_event_purchase_query_preserves_legacy_links_without_full_scan(capsys):
    rows = {
        "a-modern": {"ref_id": "event-a", "event_id": "event-a"},
        "b-ref-only": {"ref_id": "event-a"},
        "c-legacy": {"event_id": "event-a"},
        "d-empty-ref": {"ref_id": "", "event_id": "event-a"},
        "e-null-ref": {"ref_id": None, "event_id": "event-a"},
        "f-conflict": {"ref_id": "event-b", "event_id": "event-a"},
        "g-ref-wins": {"ref_id": "event-a", "event_id": "event-b"},
        "h-membership": {"type": "membership"},
    }
    for i in range(25):
        rows[f"other-{i:02d}"] = {"ref_id": "event-b", "event_id": "event-b"}
    for identifier, link in rows.items():
        db.document("purchases/" + identifier).set({"type": "event", "payer_name": "Test",
            "payer_surname": "Synthetic", "amount_total": "10.00", **link})

    app = Flask("scoped-admin-reads")
    app.add_url_rule("/purchases", "purchases", lambda: purchases_api.get_all_purchases(request))
    client = app.test_client()
    client.environ_base["HTTP_AUTHORIZATION"] = "Bearer synthetic-test-admin"
    capsys.readouterr()
    response = client.get("/purchases?event_id=event-a")
    logs = capsys.readouterr().out.splitlines()
    assert response.status_code == 200, response.get_json()
    scoped = response.get_json()
    assert [row["id"] for row in scoped] == ["a-modern", "b-ref-only", "c-legacy", "d-empty-ref", "e-null-ref", "g-ref-wins"]
    record = next(json.loads(line) for line in logs if '"http_request_completed"' in line)
    # Seven index matches, including the conflicting legacy link; unrelated purchases are never read.
    assert record["firestore_reads"] == 7
    assert record["firestore_writes"] == 0
    all_response = client.get("/purchases")
    assert all_response.status_code == 200
    all_rows = all_response.get_json()
    assert len(all_rows) == 33
    assert scoped == [row for row in all_rows if (row.get("ref_id") or row.get("event_id")) == "event-a"]
    assert client.get("/purchases?event_id=absent").get_json() == []
    assert client.get("/purchases?event_id=%20%20").status_code == 400
