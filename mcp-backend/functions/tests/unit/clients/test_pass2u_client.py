from types import SimpleNamespace

from clients.pass2u_client import Pass2URoutes


def _response(status, payload):
    return SimpleNamespace(status_code=status, json=lambda: payload, text=str(payload))


def test_update_pass_puts_model_path_with_json_headers(monkeypatch):
    seen = {}

    def fake_put(url, headers, json, timeout):
        seen.update(url=url, headers=headers, json=json)
        return _response(200, {"passId": "abc"})

    monkeypatch.setattr("clients.pass2u_client.requests.put", fake_put)
    result = Pass2URoutes.update_pass("371225", "abc", "key", {"voided": False})

    assert result.ok
    assert seen["url"].endswith("/models/371225/passes/abc")
    assert seen["headers"]["Accept"] == "application/json"
    assert seen["headers"]["x-api-key"] == "key"
    assert seen["json"] == {"voided": False}


def test_invalidate_pass_sends_voided_true(monkeypatch):
    seen = {}
    monkeypatch.setattr(
        "clients.pass2u_client.requests.put",
        lambda url, headers, json, timeout: seen.update(json=json) or _response(200, {}),
    )
    assert Pass2URoutes.invalidate_pass("371225", "abc", "key").ok
    assert seen["json"] == {"voided": True}


def test_update_pass_returns_error_result_on_403(monkeypatch):
    monkeypatch.setattr(
        "clients.pass2u_client.requests.put",
        lambda url, headers, json, timeout: _response(403, {"message": "Missing Authentication Token"}),
    )
    monkeypatch.setattr("clients.pass2u_client.log_external_error", lambda **kwargs: None)
    result = Pass2URoutes.update_pass("371225", "abc", "key", {})

    assert result.ok is False
    assert result.status_code == 403
    assert "Missing Authentication Token" in result.error_message
