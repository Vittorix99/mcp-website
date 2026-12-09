import pytest
import requests

from services.gender import gender_service
from services.gender.gender_service import GenderServiceUnavailable, HttpGenderLookup


class _Response:
    def __init__(self, status=200, payload=None, bad_json=False):
        self.status, self.payload, self.bad_json = status, payload, bad_json

    def raise_for_status(self):
        if self.status >= 400:
            raise requests.HTTPError(f"{self.status}")

    def json(self):
        if self.bad_json:
            raise ValueError("not json")
        return self.payload


def _get(monkeypatch, outcome):
    def fake(*_args, **_kwargs):
        if isinstance(outcome, Exception):
            raise outcome
        return outcome
    monkeypatch.setattr(gender_service.requests, "get", fake)


@pytest.mark.parametrize("outcome", [
    requests.ConnectionError("down"),
    requests.Timeout("slow"),
    _Response(status=429),
    _Response(status=503),
    _Response(bad_json=True),
])
def test_service_trouble_is_reported_as_unavailable(monkeypatch, outcome):
    _get(monkeypatch, outcome)

    with pytest.raises(GenderServiceUnavailable):
        HttpGenderLookup().lookup("giulia")


def test_unknown_name_is_not_an_outage(monkeypatch):
    _get(monkeypatch, _Response(payload={"gender": None, "probability": 0}))

    assert HttpGenderLookup().lookup("xyzzy") == ("N/A", 0.0)


def test_known_name_returns_gender(monkeypatch):
    _get(monkeypatch, _Response(payload={"gender": "female", "probability": 0.987}))

    assert HttpGenderLookup().lookup("giulia") == ("female", 0.99)
