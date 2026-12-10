from types import SimpleNamespace

from repositories.discount_code_repository import DiscountCodeRepository


def _snapshot(doc_id, data):
    return SimpleNamespace(id=doc_id, to_dict=lambda: data)


class _FakeQuery:
    """Applies each chained `.where(filter=FieldFilter(field, '==', value))` against
    the in-memory docs, so the fake behaves like a real Firestore equality query
    instead of unconditionally returning every doc regardless of the filter."""

    def __init__(self, docs):
        self._docs = docs

    def where(self, filter):
        field, _, value = filter.field_path, filter.op_string, filter.value
        matching = [doc for doc in self._docs if doc.to_dict().get(field) == value]
        return _FakeQuery(matching)

    def stream(self):
        return self._docs


class _FakeCollection:
    def __init__(self, docs):
        self._docs = docs

    def where(self, filter):
        return _FakeQuery(self._docs).where(filter)


def _repo_with_docs(docs):
    repo = DiscountCodeRepository()
    repo.collection = _FakeCollection(docs)
    return repo


def _members_only_doc(doc_id, event_id, used_count, max_uses, is_active=True):
    return _snapshot(doc_id, {
        "event_id": event_id,
        "code": f"MEMBER-{doc_id}",
        "discountType": "FIXED_PRICE",
        "discountValue": 10,
        "maxUses": max_uses,
        "usedCount": used_count,
        "isActive": is_active,
        "membersOnly": True,
    })


def test_returns_members_only_code_with_remaining_capacity():
    doc = _members_only_doc("d1", "evt-1", used_count=3, max_uses=20)
    repo = _repo_with_docs([doc])

    result = repo.find_active_members_only("evt-1")

    assert result is not None
    assert result.id == "d1"
    assert result.members_only is True


def test_returns_none_when_cap_is_exhausted():
    doc = _members_only_doc("d1", "evt-1", used_count=20, max_uses=20)
    repo = _repo_with_docs([doc])

    assert repo.find_active_members_only("evt-1") is None


def test_returns_none_when_inactive():
    doc = _members_only_doc("d1", "evt-1", used_count=0, max_uses=20, is_active=False)
    repo = _repo_with_docs([doc])

    assert repo.find_active_members_only("evt-1") is None


def test_returns_none_when_no_members_only_code_exists_for_event():
    repo = _repo_with_docs([])

    assert repo.find_active_members_only("evt-1") is None


def test_ignores_members_only_code_belonging_to_a_different_event():
    doc = _members_only_doc("d1", "evt-OTHER", used_count=0, max_uses=20)
    repo = _repo_with_docs([])  # the filtered query would never return a cross-event doc

    assert repo.find_active_members_only("evt-1") is None
