"""Exercise the SDK query boundary without downloading registration documents."""
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest
from google.auth.credentials import AnonymousCredentials
from google.cloud.firestore_v1 import Client
from google.cloud.firestore_v1.types import (Document, RunAggregationQueryResponse, RunQueryResponse,
                                           StructuredQuery)

from models import Event
from repositories.participant_repository import ParticipantRepository
from services.events.events_service import EventsService


class _ReadBackend:
    def __init__(self):
        # Legacy rows without event_id/membershipId still count; adjacent events do not.
        self.rows = {"legacy": [{}, {"membershipId": "member-1"}, {"event_id": "wrong"}],
                     "empty": [], "other": [{}, {}]}
        self.document_reads = 0
        self.aggregations = 0

    def _rows(self, request, query):
        query = StructuredQuery.to_dict(query, preserving_proto_field_name=True)
        assert query["from_"][0]["collection_id"] == "participants_event"
        assert not query.get("where") and not query.get("order_by")
        return self.rows[request["parent"].rsplit("/", 1)[-1]]

    def run_query(self, request, **kwargs):
        rows = self._rows(request, request["structured_query"])
        self.document_reads += len(rows)
        return iter(RunQueryResponse(document=Document(name=request["parent"] +
                    f"/participants_event/p{index}"), read_time=datetime.now(timezone.utc))
                    for index, _ in enumerate(rows))

    def run_aggregation_query(self, request, **kwargs):
        query = request["structured_aggregation_query"]
        rows = self._rows(request, query.structured_query)
        aggregation = query.aggregations[0]
        assert "count" in aggregation
        self.aggregations += 1
        return iter([RunAggregationQueryResponse(result={"aggregate_fields": {
            aggregation.alias: {"integer_value": len(rows)}}})])


@pytest.fixture
def count_repository(monkeypatch):
    backend = _ReadBackend()
    monkeypatch.setattr(Client, "_firestore_api", property(lambda self: backend))
    client = Client(project="demo-mcp-test", credentials=AnonymousCredentials())
    repository = ParticipantRepository()
    repository.base_collection = client.collection("participants")
    return repository, backend


@pytest.mark.parametrize("event_id, expected", [("legacy", 3), ("empty", 0)])
def test_count_is_exact_for_all_scoped_rows_without_document_downloads(count_repository, event_id, expected):
    repository, backend = count_repository

    assert repository.count(event_id) == expected
    assert backend.document_reads == 0
    assert backend.aggregations == 1


def test_admin_list_counts_live_registrations_instead_of_stored_event_counter(count_repository):
    repository, backend = count_repository
    events = [Event(id="legacy", title="Legacy", participants_count=999),
              Event(id="empty", title="Empty", participants_count=999)]
    service = EventsService(event_repository=SimpleNamespace(stream_models=lambda: iter(events)),
                            participant_repository=repository)

    payload = [event.to_payload() for event in service.get_all_events()]

    assert [(row["id"], row["title"], row["participantsCount"]) for row in payload] == [
        ("legacy", "Legacy", 3), ("empty", "Empty", 0)]
    assert backend.document_reads == 0
    assert backend.aggregations == 2


@pytest.mark.parametrize("slug", [None, "legacy-slug"])
def test_admin_detail_counts_live_registrations_by_id_or_slug(count_repository, slug):
    repository, backend = count_repository
    event = Event(id="legacy", title="Legacy", slug="legacy-slug", participants_count=999)
    service = EventsService(event_repository=SimpleNamespace(
        get_model=lambda identifier: event if identifier == "legacy" else None,
        get_model_by_slug=lambda value: event if value == "legacy-slug" else None),
        participant_repository=repository)

    payload = service.get_event_by_id(event_id="legacy", slug=slug).to_payload()

    assert payload["event"]["participantsCount"] == 3
    assert payload["event"]["slug"] == "legacy-slug"
    assert backend.document_reads == 0
    assert backend.aggregations == 1


@pytest.mark.parametrize("failure", ["empty_result", "unavailable", "malformed_result"])
def test_count_preserves_zero_fallback_for_unavailable_or_missing_results(count_repository, monkeypatch, failure):
    repository, backend = count_repository

    def unavailable(*args, **kwargs):
        if failure == "unavailable":
            raise RuntimeError("Firestore unavailable")
        return iter([] if failure == "empty_result" else [object()])

    monkeypatch.setattr(backend, "run_aggregation_query", unavailable)

    assert repository.count("legacy") == 0
    assert backend.document_reads == 0
