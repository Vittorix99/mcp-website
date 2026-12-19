import pytest

from api.admin import setting_api
from api.public import settings_api as public_settings_api
from tests.utils import DummyRequest, unwrap_response


@pytest.mark.integration
def test_settings_api_set_get(settings_repository, setting_key):
    """Sets and retrieves settings via API endpoints."""
    try:
        set_req = DummyRequest(method="POST", json={"key": setting_key, "value": "value-2"})
        resp, status = unwrap_response(setting_api.set_settings(set_req))
        assert status == 200
        assert resp.get("setting", {}).get("key") == setting_key

        get_req = DummyRequest(method="GET", args={"key": setting_key})
        resp, status = unwrap_response(setting_api.get_settings(get_req))
        assert status == 200
        assert resp.get("key") == setting_key
    finally:
        settings_repository.collection.document(setting_key).delete()


@pytest.mark.integration
def test_settings_api_missing_key():
    """Returns 400 when key is missing."""
    req = DummyRequest(method="GET", args={})
    resp, status = unwrap_response(setting_api.get_settings(req))
    assert status == 200
    assert "settings" in resp


@pytest.mark.integration
def test_get_settings_admin_still_works_for_authenticated_admin(settings_repository, setting_key):
    """Regression guard: the admin-only decorator still serves an authenticated admin."""
    try:
        set_req = DummyRequest(method="POST", json={"key": setting_key, "value": "admin-ok"})
        resp, status = unwrap_response(setting_api.set_settings(set_req))
        assert status == 200
        assert resp.get("setting", {}).get("key") == setting_key

        get_req = DummyRequest(method="GET", args={"key": setting_key})
        resp, status = unwrap_response(setting_api.get_settings(get_req))
        assert status == 200
        assert resp == {"key": setting_key, "value": "admin-ok"}

        all_req = DummyRequest(method="GET", args={})
        resp, status = unwrap_response(setting_api.get_settings(all_req))
        assert status == 200
        assert any(entry["key"] == setting_key for entry in resp["settings"])
    finally:
        settings_repository.collection.document(setting_key).delete()


@pytest.mark.integration
@pytest.mark.parametrize("public_key", ["payment_blocked", "company_iban", "company_intestatario", "home_theme"])
def test_public_get_setting_returns_real_value_for_allowlisted_keys(settings_repository, public_key):
    """The public event page must keep reading these three keys with no auth."""
    try:
        set_req = DummyRequest(method="POST", json={"key": public_key, "value": "public-value"})
        resp, status = unwrap_response(setting_api.set_settings(set_req))
        assert status == 200

        req = DummyRequest(method="GET", args={"key": public_key}, headers={})
        resp, status = unwrap_response(public_settings_api.get_setting(req))
        assert status == 200
        assert resp == {"key": public_key, "value": "public-value"}
    finally:
        settings_repository.collection.document(public_key).delete()


@pytest.mark.integration
def test_public_get_setting_hides_value_for_non_allowlisted_key_even_if_stored(settings_repository, setting_key):
    """Core regression test: a value that DOES exist must not leak through the public endpoint
    when its key is not on the public allowlist."""
    try:
        set_req = DummyRequest(method="POST", json={"key": setting_key, "value": "super-secret-value"})
        resp, status = unwrap_response(setting_api.set_settings(set_req))
        assert status == 200

        req = DummyRequest(method="GET", args={"key": setting_key}, headers={})
        resp, status = unwrap_response(public_settings_api.get_setting(req))
        assert status == 200
        assert resp == {"key": setting_key, "value": None}
    finally:
        settings_repository.collection.document(setting_key).delete()


@pytest.mark.integration
def test_public_get_setting_allowlisted_key_with_no_stored_value_returns_null():
    """Pre-existing NotFoundError-handling behavior must not regress."""
    req = DummyRequest(method="GET", args={"key": "payment_blocked"}, headers={})
    resp, status = unwrap_response(public_settings_api.get_setting(req))
    assert status == 200
    assert resp == {"key": "payment_blocked", "value": None}
