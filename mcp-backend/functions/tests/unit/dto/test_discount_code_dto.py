import pytest
from pydantic import ValidationError

from dto.discount_code_dto import CreateDiscountCodeRequestDTO


def _base_payload(**overrides):
    payload = {
        "code": "MCP50",
        "discount_type": "PERCENTAGE",
        "discount_value": 50,
        "max_uses": 5,
    }
    payload.update(overrides)
    return payload


def test_code_is_required_when_not_members_only():
    with pytest.raises(ValidationError):
        CreateDiscountCodeRequestDTO(**_base_payload(code=None))


def test_members_only_allows_missing_code():
    dto = CreateDiscountCodeRequestDTO(**_base_payload(code=None, members_only=True))
    assert dto.members_only is True
    assert dto.code is None


def test_members_only_defaults_false():
    dto = CreateDiscountCodeRequestDTO(**_base_payload())
    assert dto.members_only is False


def test_members_only_accepts_camel_case_alias():
    dto = CreateDiscountCodeRequestDTO(**_base_payload(code=None, membersOnly=True))
    assert dto.members_only is True


def test_members_only_rejects_restricted_membership_id():
    with pytest.raises(ValidationError):
        CreateDiscountCodeRequestDTO(
            **_base_payload(code=None, members_only=True, restricted_membership_id="mem-1")
        )


def test_members_only_rejects_restricted_email():
    with pytest.raises(ValidationError):
        CreateDiscountCodeRequestDTO(
            **_base_payload(code=None, members_only=True, restricted_email="member@example.com")
        )


def test_non_members_only_still_allows_restricted_membership_id():
    dto = CreateDiscountCodeRequestDTO(**_base_payload(restricted_membership_id="mem-1"))
    assert dto.restricted_membership_id == "mem-1"
