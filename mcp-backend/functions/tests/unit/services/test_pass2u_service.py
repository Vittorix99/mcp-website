from types import SimpleNamespace

import pytest

from models import Membership
from services.memberships.pass2u_service import (
    DisabledPass2UService,
    FakePass2UService,
    Pass2UError,
    Pass2UService,
)


def _membership(end_date="31-12-2026"):
    return Membership(
        name="Mario",
        surname="Rossi",
        email="mario@example.com",
        end_date=end_date,
    )


def test_create_membership_pass_success(monkeypatch):
    service = Pass2UService()
    captured = {}

    monkeypatch.setattr(service, "_get_model_id", lambda: "371225")
    monkeypatch.setattr("services.memberships.pass2u_service.PASS2U_API_KEY", "api-key")
    monkeypatch.setattr(
        "services.memberships.pass2u_service.to_iso8601_datetime",
        lambda value: "2026-12-31T23:59:59+00:00",
    )

    def fake_create_pass(model_id, api_key, body):
        captured["model_id"] = model_id
        captured["api_key"] = api_key
        captured["body"] = body
        return SimpleNamespace(status_code=201, ok=True, payload={"passId": "pass-123"}, error_message=None)

    monkeypatch.setattr("services.memberships.pass2u_service.Pass2URoutes.create_pass", fake_create_pass)

    result = service.create_membership_pass("mem-1", _membership())

    assert result is not None
    assert result.pass_id == "pass-123"
    assert result.wallet_url.endswith("/pass-123")
    assert captured["model_id"] == "371225"
    assert captured["api_key"] == "api-key"
    assert captured["body"]["expirationDate"] == "2026-12-31T23:59:59+00:00"
    assert {"key": "mail", "value": "mario@example.com"} in captured["body"]["fields"]


def test_create_membership_pass_returns_none_on_bad_response(monkeypatch):
    service = Pass2UService()
    monkeypatch.setattr(service, "_get_model_id", lambda: "371225")
    monkeypatch.setattr("services.memberships.pass2u_service.PASS2U_API_KEY", "api-key")
    monkeypatch.setattr(
        "services.memberships.pass2u_service.Pass2URoutes.create_pass",
        lambda **kwargs: SimpleNamespace(status_code=200, ok=True, payload={}, error_message=None),
    )

    result = service.create_membership_pass("mem-1", _membership())
    assert result is None


def test_create_membership_pass_returns_none_on_conflict(monkeypatch):
    service = Pass2UService()
    monkeypatch.setattr(service, "_get_model_id", lambda: "371225")
    monkeypatch.setattr("services.memberships.pass2u_service.PASS2U_API_KEY", "api-key")
    monkeypatch.setattr(
        "services.memberships.pass2u_service.Pass2URoutes.create_pass",
        lambda **kwargs: SimpleNamespace(status_code=409, ok=False, payload={}, error_message="conflict"),
    )

    result = service.create_membership_pass("mem-1", _membership())
    assert result is None


def test_invalidate_membership_pass_treats_404_as_failure(monkeypatch):
    # Con il modello sbagliato Pass2U risponde 404: non e' "gia' eliminato", il pass resta attivo.
    service = Pass2UService()
    monkeypatch.setattr(service, "_get_model_id", lambda: "371225")
    monkeypatch.setattr("services.memberships.pass2u_service.PASS2U_API_KEY", "api-key")
    monkeypatch.setattr(
        "services.memberships.pass2u_service.Pass2URoutes.invalidate_pass",
        lambda **kwargs: SimpleNamespace(status_code=404, ok=False, payload={}, error_message="not found"),
    )

    assert service.invalidate_membership_pass("pass-123") is False


def test_invalidate_membership_pass_failure(monkeypatch):
    service = Pass2UService()
    monkeypatch.setattr(service, "_get_model_id", lambda: "371225")
    monkeypatch.setattr("services.memberships.pass2u_service.PASS2U_API_KEY", "api-key")
    monkeypatch.setattr(
        "services.memberships.pass2u_service.Pass2URoutes.invalidate_pass",
        lambda **kwargs: SimpleNamespace(status_code=500, ok=False, payload={}, error_message="boom"),
    )

    assert service.invalidate_membership_pass("pass-123") is False


def _ready(monkeypatch):
    service = Pass2UService()
    monkeypatch.setattr(service, "_get_model_id", lambda: "371225")
    monkeypatch.setattr("services.memberships.pass2u_service.PASS2U_API_KEY", "api-key")
    monkeypatch.setattr(
        "services.memberships.pass2u_service.to_iso8601_datetime",
        lambda value: "2026-12-31T23:59:59+00:00",
    )
    monkeypatch.setattr("services.memberships.pass2u_service.log_external_error", lambda **kwargs: None)
    return service


def _result(status, payload=None, error=None):
    return SimpleNamespace(status_code=status, ok=200 <= status < 300, payload=payload or {}, error_message=error)


def test_ensure_without_existing_pass_creates_it(monkeypatch):
    service = _ready(monkeypatch)
    monkeypatch.setattr(
        "services.memberships.pass2u_service.Pass2URoutes.create_pass",
        lambda **kwargs: _result(201, {"passId": "new-1"}),
    )

    assert service.ensure_membership_pass("mem-1", _membership()).pass_id == "new-1"


def test_ensure_with_existing_pass_reactivates_and_updates_fields(monkeypatch):
    service = _ready(monkeypatch)
    seen = {}

    def fake_update(model_id, pass_id, api_key, body, **kwargs):
        seen.update(model_id=model_id, pass_id=pass_id, body=body)
        return _result(200, {})

    monkeypatch.setattr("services.memberships.pass2u_service.Pass2URoutes.update_pass", fake_update)
    monkeypatch.setattr(
        "services.memberships.pass2u_service.Pass2URoutes.create_pass",
        lambda **kwargs: (_ for _ in ()).throw(AssertionError("must not create")),
    )

    result = service.ensure_membership_pass("mem-1", _membership(), existing_pass_id="old-9")

    assert result.pass_id == "old-9"
    assert result.wallet_url.endswith("/old-9")
    assert seen["model_id"] == "371225" and seen["pass_id"] == "old-9"
    assert seen["body"]["voided"] is False
    assert seen["body"]["expirationDate"] == "2026-12-31T23:59:59+00:00"
    assert {"key": "mail", "value": "mario@example.com"} in seen["body"]["fields"]


def test_update_retries_without_expiration_date_when_pass2u_rejects_it(monkeypatch):
    service = _ready(monkeypatch)
    bodies = []

    def fake_update(model_id, pass_id, api_key, body, **kwargs):
        bodies.append(body)
        return _result(422, {}, "bad expirationDate") if "expirationDate" in body else _result(200, {})

    monkeypatch.setattr("services.memberships.pass2u_service.Pass2URoutes.update_pass", fake_update)

    assert service.ensure_membership_pass("mem-1", _membership(), existing_pass_id="old-9").pass_id == "old-9"
    assert len(bodies) == 2 and "expirationDate" not in bodies[1]


def test_ensure_duplicate_barcode_raises_readable_error(monkeypatch):
    service = _ready(monkeypatch)
    monkeypatch.setattr(
        "services.memberships.pass2u_service.Pass2URoutes.create_pass",
        lambda **kwargs: _result(403, {}, "Duplicated barcode"),
    )

    with pytest.raises(Pass2UError) as err:
        service.ensure_membership_pass("mem-1", _membership())

    assert "codice a barre" in str(err.value)
    assert "None" not in str(err.value)


def test_ensure_other_http_error_reports_status(monkeypatch):
    service = _ready(monkeypatch)
    monkeypatch.setattr(
        "services.memberships.pass2u_service.Pass2URoutes.create_pass",
        lambda **kwargs: _result(500, {}, "boom"),
    )

    with pytest.raises(Pass2UError, match="500"):
        service.ensure_membership_pass("mem-1", _membership())


def test_ensure_network_failure_becomes_pass2u_error(monkeypatch):
    service = _ready(monkeypatch)

    def boom(**kwargs):
        raise ConnectionError("down")

    monkeypatch.setattr("services.memberships.pass2u_service.Pass2URoutes.create_pass", boom)

    with pytest.raises(Pass2UError):
        service.ensure_membership_pass("mem-1", _membership())


def test_fake_and_disabled_services_support_ensure():
    fake = FakePass2UService().ensure_membership_pass("mem-1", _membership(), existing_pass_id="FAKE-1")
    assert fake.pass_id == "FAKE-1"
    with pytest.raises(Pass2UError):
        DisabledPass2UService().ensure_membership_pass("mem-1", _membership())


def test_ensure_recreates_the_pass_when_the_saved_one_is_not_found(monkeypatch):
    # Pass creato con un altro modello o cancellato in Pass2U: il PUT risponde 404.
    service = _ready(monkeypatch)
    monkeypatch.setattr(
        "services.memberships.pass2u_service.Pass2URoutes.update_pass",
        lambda *args, **kwargs: _result(404, {}, "not found"),
    )
    monkeypatch.setattr(
        "services.memberships.pass2u_service.Pass2URoutes.create_pass",
        lambda **kwargs: _result(201, {"passId": "fresh-1"}),
    )

    assert service.ensure_membership_pass("mem-1", _membership(), existing_pass_id="gone").pass_id == "fresh-1"


def test_ensure_keeps_configuration_errors_readable(monkeypatch):
    service = Pass2UService()
    monkeypatch.setattr(service, "_get_model_id", lambda: (_ for _ in ()).throw(RuntimeError("PASS2U_API_KEY non configurata")))
    monkeypatch.setattr("services.memberships.pass2u_service.log_external_error", lambda **kwargs: None)

    with pytest.raises(Pass2UError, match="PASS2U_API_KEY non configurata"):
        service.ensure_membership_pass("mem-1", _membership())
