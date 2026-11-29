"""Opt-in benchmark, outside the backend folder on purpose: a file there would change the backend release identity."""
import pytest

from services.core import auth_service


@pytest.fixture(autouse=True)
def _synthetic_admin(monkeypatch):
    # Emulator only (the test checks it): any bearer token is the synthetic admin, as in the backend test suite.
    monkeypatch.setattr(auth_service.auth, "verify_id_token", lambda token: {"admin": True, "uid": "test-admin"})
