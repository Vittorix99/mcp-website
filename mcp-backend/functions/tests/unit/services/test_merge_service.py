from types import SimpleNamespace

import pytest

from models import Membership
from services.memberships.merge_service import MergeService
from errors.service_errors import NotFoundError, ValidationError


class _DummyMembershipRepo:
    def __init__(self):
        self.models = {}
        self.deleted = []
        self.updated_calls = []
        self.merging_calls = []

    def merge_atomic(self, source_id, target_id, choices=None):
        from domain.membership_rules import combine_membership_models
        self.choices = choices
        source, target = self.models[source_id], self.models[target_id]
        self.models[target_id] = combine_membership_models(source, target, choices)
        self.delete(source_id)
        return {'participants_updated': 3, 'membership_years': self.models[target_id].membership_years,
                'old_wallet_ids': [source.wallet_pass_id] if source.wallet_pass_id else []}

    def set_merging(self, membership_id, value):
        self.merging_calls.append((membership_id, value))

    def update_from_model(self, membership_id, model):
        self.models[membership_id] = model

    def clear_wallet(self, membership_id):
        self.update_fields(membership_id, {"wallet_pass_id": None, "wallet_url": None})

    def set_wallet(self, membership_id, pass_id, wallet_url):
        self.update_fields(membership_id, {"wallet_pass_id": pass_id, "wallet_url": wallet_url})

    def get(self, membership_id):
        return self.models.get(membership_id)

    def update_fields(self, membership_id, payload):
        self.updated_calls.append((membership_id, payload))
        model = self.models.get(membership_id)
        if not model:
            return False
        for key, value in payload.items():
            if hasattr(model, key):
                try:
                    from google.cloud.firestore_v1 import DELETE_FIELD
                    if value is DELETE_FIELD:
                        setattr(model, key, None)
                        continue
                except Exception:
                    pass
                setattr(model, key, value)
        return True

    def delete(self, membership_id):
        self.deleted.append(membership_id)
        self.models.pop(membership_id, None)


class _DummyParticipantRepo:
    def __init__(self, updated=0):
        self.updated = updated
        self.calls = []

    def update_membership_reference(self, old_membership_id, new_membership_id):
        self.calls.append((old_membership_id, new_membership_id))
        updated, self.updated = self.updated, 0
        return updated


def _membership(**kwargs):
    defaults = dict(
        name="Mario",
        surname="Rossi",
        email="mario@example.com",
        phone="+390000000000",
        birthdate="01-01-1990",
        start_date="2026-01-01T10:00:00+00:00",
        end_date="31-12-2026",
        subscription_valid=True,
        membership_sent=True,
        membership_type="manual",
        purchases=[],
        attended_events=[],
        renewals=[],
        membership_years=[],
    )
    defaults.update(kwargs)
    return Membership(**defaults)


def test_merge_combines_memberships_and_relinks_participants(monkeypatch):
    membership_repo = _DummyMembershipRepo()
    participant_repo = _DummyParticipantRepo(updated=3)
    service = MergeService(membership_repository=membership_repo, participant_repository=participant_repo)

    source = _membership(
        email="source@example.com",
        purchases=["p1"],
        attended_events=["e1"],
        renewals=[{"year": 2025, "start_date": "2025-01-01T10:00:00+00:00", "end_date": "31-12-2025", "purchase_id": "p1", "fee": 15.0}],
        membership_years=[2025],
        wallet_pass_id="old-pass",
        wallet_url="https://wallet.old",
    )
    source.id = "source-1"

    target = _membership(
        email="target@example.com",
        purchases=["p2"],
        attended_events=["e2"],
        renewals=[{"year": 2026, "start_date": "2026-01-01T10:00:00+00:00", "end_date": "31-12-2026", "purchase_id": "p2", "fee": 15.0}],
        membership_years=[2026],
        wallet_pass_id="target-old-pass",
        wallet_url="https://wallet.target.old",
    )
    target.id = "target-1"

    membership_repo.models[source.id] = source
    membership_repo.models[target.id] = target

    invalidated = []
    ensured = []

    class _Pass2UStub:
        def invalidate_membership_pass(self, pass_id):
            invalidated.append(pass_id)
            return True

        def ensure_membership_pass(self, membership_id, membership, existing_pass_id=None):
            ensured.append((membership_id, membership.email, existing_pass_id))
            return SimpleNamespace(pass_id=existing_pass_id, wallet_url="https://wallet.target.updated")

    service.pass2u_service = _Pass2UStub()

    result = service.merge("source-1", "target-1", {"phone": "source"})

    assert result["participants_updated"] == 3
    assert participant_repo.calls == []
    assert membership_repo.merging_calls == []
    assert membership_repo.choices == {"phone": "source"}
    # Si annulla solo il pass della sorgente; quello del target viene riattivato e aggiornato.
    assert invalidated == ["old-pass"]
    assert ensured == [("target-1", "target@example.com", "target-old-pass")]
    assert result["wallet_status"] == "ok" and result["wallet_error"] is None
    assert "source-1" in membership_repo.deleted

    merged_target = membership_repo.models["target-1"]
    assert sorted(merged_target.purchases) == ["p1", "p2"]
    assert sorted(merged_target.attended_events) == ["e1", "e2"]
    assert merged_target.membership_years == [2025, 2026]
    assert merged_target.wallet_pass_id == "target-old-pass"
    assert merged_target.wallet_url == "https://wallet.target.updated"


def _wallet_failure_service(error):
    repo = _DummyMembershipRepo()
    source = _membership(email="source@example.com")
    source.id = "source-1"
    target = _membership(email="target@example.com", wallet_pass_id="target-pass", wallet_url="https://wallet.t")
    target.id = "target-1"
    repo.models.update({"source-1": source, "target-1": target})

    class _Failing:
        def invalidate_membership_pass(self, pass_id):
            return True

        def ensure_membership_pass(self, *args, **kwargs):
            raise error

    return MergeService(membership_repository=repo, participant_repository=_DummyParticipantRepo(),
                        pass2u_service=_Failing()), repo


def test_merge_succeeds_and_reports_readable_wallet_error():
    from services.memberships.pass2u_service import Pass2UError
    service, repo = _wallet_failure_service(Pass2UError("Pass2U ha risposto 500: boom"))

    result = service.merge("source-1", "target-1")

    assert result["message"] == "Merge completato"
    assert result["wallet_status"] == "failed"
    assert result["wallet_error"] == "Pass2U ha risposto 500: boom"
    assert repo.models["target-1"].wallet_pass_id == "target-pass"
    assert result["wallet_pass_id"] == "target-pass"


def test_merge_never_raises_on_unexpected_wallet_failure():
    service, _ = _wallet_failure_service(RuntimeError("socket closed secret-token"))

    result = service.merge("source-1", "target-1")

    assert result["wallet_status"] == "failed"
    assert "secret-token" not in result["wallet_error"]


def test_merge_rejects_same_membership_id():
    service = MergeService(membership_repository=_DummyMembershipRepo(), participant_repository=_DummyParticipantRepo())
    with pytest.raises(ValidationError):
        service.merge("same-id", "same-id")


def test_merge_requires_existing_source_and_target():
    service = MergeService(membership_repository=_DummyMembershipRepo(), participant_repository=_DummyParticipantRepo())
    with pytest.raises(NotFoundError):
        service.merge("missing-source", "target")


def test_merge_reports_when_the_source_pass_could_not_be_voided():
    repo = _DummyMembershipRepo()
    source = _membership(email="source@example.com", wallet_pass_id="src-pass")
    source.id = "source-1"
    target = _membership(email="target@example.com")
    target.id = "target-1"
    repo.models.update({"source-1": source, "target-1": target})

    class _Stub:
        def invalidate_membership_pass(self, pass_id):
            return False

        def ensure_membership_pass(self, membership_id, membership, existing_pass_id=None):
            return SimpleNamespace(pass_id="new", wallet_url="https://w/new")

    service = MergeService(membership_repository=repo, participant_repository=_DummyParticipantRepo(), pass2u_service=_Stub())
    result = service.merge("source-1", "target-1")

    assert result["source_wallet_voided"] is False
    assert result["wallet_status"] == "ok"
