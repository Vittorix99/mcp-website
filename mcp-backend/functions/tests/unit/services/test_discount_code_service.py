from datetime import datetime, timezone

import pytest

from errors.service_errors import ValidationError
from models import DiscountCode, DiscountType, Membership
from services.payments.discount_code_service import DiscountCodeService


class _DiscountCodeRepo:
    def __init__(self, model=None):
        self.model = model

    def get_by_code_and_event(self, code, event_id):
        if self.model and self.model.code == code and self.model.event_id == event_id:
            return self.model
        return None

    def find_active_members_only(self, event_id):
        if (
            self.model
            and self.model.event_id == event_id
            and self.model.members_only
            and self.model.is_active
            and int(self.model.used_count or 0) < int(self.model.max_uses or 0)
        ):
            return self.model
        return None


def _active_membership(**overrides):
    current_year = datetime.now(timezone.utc).year
    defaults = dict(
        id="mem-active",
        email="member@example.com",
        subscription_valid=True,
        membership_years=[current_year],
    )
    defaults.update(overrides)
    return Membership(**defaults)


class _MembershipRepo:
    def __init__(self, model=None):
        self.model = model

    def get(self, membership_id):
        if self.model and self.model.id == membership_id:
            return self.model
        return None


def _service(discount_code=None, membership=None):
    return DiscountCodeService(
        discount_code_repository=_DiscountCodeRepo(discount_code),
        membership_repository=_MembershipRepo(membership),
    )


def test_apply_discount_percentage():
    result = _service().apply_discount(20, "PERCENTAGE", 50)
    assert result == {"final_price": 10.0, "discount_amount": 10.0}


def test_apply_discount_fixed_rejects_negative_final_price():
    with pytest.raises(ValidationError):
        _service().apply_discount(20, "FIXED", 25)


def test_apply_discount_fixed_price_sets_final_price():
    result = _service().apply_discount(25, "FIXED_PRICE", 10)
    assert result == {"final_price": 10.0, "discount_amount": 15.0}


def test_apply_discount_fixed_price_rejects_price_above_original():
    with pytest.raises(ValidationError):
        _service().apply_discount(8, "FIXED_PRICE", 10)


def test_validate_discount_code_rejects_multi_participant_purchase():
    discount_code = DiscountCode(
        id="disc-1",
        event_id="evt-1",
        code="MCP50",
        discount_type=DiscountType.PERCENTAGE,
        discount_value=50,
        max_uses=5,
        used_count=0,
        is_active=True,
    )
    result = _service(discount_code).validate_discount_code(
        event_id="evt-1",
        code="mcp50",
        participants_count=2,
        payer_email="user@example.com",
        event_price=20,
    )
    assert result.valid is False
    assert result.error_message == "Il codice sconto è valido solo per acquisti singoli"


def test_validate_membership_restriction_uses_membership_email():
    discount_code = DiscountCode(
        id="disc-1",
        event_id="evt-1",
        code="MEMBER",
        discount_type=DiscountType.FIXED_PRICE,
        discount_value=10,
        max_uses=5,
        used_count=0,
        is_active=True,
        restricted_membership_id="mem-1",
    )
    membership = Membership(id="mem-1", email="member@example.com")
    result = _service(discount_code, membership).validate_discount_code(
        event_id="evt-1",
        code="member",
        participants_count=1,
        payer_email="member@example.com",
        payer_membership_id="mem-1",
        event_price=25,
    )
    assert result.valid is True
    assert result.discount_amount == 15.0


def _members_only_code(**overrides):
    defaults = dict(
        id="disc-members",
        event_id="evt-1",
        code="MEMBER-AUTO",
        discount_type=DiscountType.FIXED_PRICE,
        discount_value=10,
        max_uses=5,
        used_count=0,
        is_active=True,
        members_only=True,
    )
    defaults.update(overrides)
    return DiscountCode(**defaults)


def test_members_only_code_accepted_for_active_member():
    discount_code = _members_only_code()
    membership = _active_membership()
    result = _service(discount_code).validate_discount_code(
        event_id="evt-1",
        code="member-auto",
        participants_count=1,
        payer_email="member@example.com",
        payer_membership=membership,
        event_price=25,
    )
    assert result.valid is True
    assert result.final_price == 10.0
    assert result.discount_amount == 15.0


def test_members_only_code_rejected_when_no_membership_passed():
    discount_code = _members_only_code()
    result = _service(discount_code).validate_discount_code(
        event_id="evt-1",
        code="member-auto",
        participants_count=1,
        payer_email="nonmember@example.com",
        event_price=25,
    )
    assert result.valid is False
    assert result.error_message == "Codice sconto non valido per questo account"


def test_members_only_code_rejected_for_expired_membership():
    discount_code = _members_only_code()
    expired = _active_membership(subscription_valid=True, membership_years=[2020])
    result = _service(discount_code).validate_discount_code(
        event_id="evt-1",
        code="member-auto",
        participants_count=1,
        payer_email="member@example.com",
        payer_membership=expired,
        event_price=25,
    )
    assert result.valid is False
    assert result.error_message == "Codice sconto non valido per questo account"


def test_members_only_code_rejected_for_inactive_subscription_flag():
    discount_code = _members_only_code()
    inactive_flag = _active_membership(subscription_valid=False)
    result = _service(discount_code).validate_discount_code(
        event_id="evt-1",
        code="member-auto",
        participants_count=1,
        payer_email="member@example.com",
        payer_membership=inactive_flag,
        event_price=25,
    )
    assert result.valid is False
    assert result.error_message == "Codice sconto non valido per questo account"


def test_members_only_code_rejected_when_cap_exhausted():
    discount_code = _members_only_code(used_count=5, max_uses=5)
    membership = _active_membership()
    result = _service(discount_code).validate_discount_code(
        event_id="evt-1",
        code="member-auto",
        participants_count=1,
        payer_email="member@example.com",
        payer_membership=membership,
        event_price=25,
    )
    assert result.valid is False
    assert result.error_message == "Codice sconto non più disponibile"


def test_members_only_code_rejected_when_inactive():
    discount_code = _members_only_code(is_active=False)
    membership = _active_membership()
    result = _service(discount_code).validate_discount_code(
        event_id="evt-1",
        code="member-auto",
        participants_count=1,
        payer_email="member@example.com",
        payer_membership=membership,
        event_price=25,
    )
    assert result.valid is False
    assert result.error_message == "Codice sconto non più disponibile"


def test_members_only_code_ignores_restricted_fields_if_somehow_both_set():
    # Defensive: DTO validation keeps these mutually exclusive, but the service
    # must not trust that and must still require active membership, never
    # falling back to the restricted_membership_id/email branch.
    discount_code = _members_only_code(
        restricted_membership_id="should-be-ignored",
        restricted_email="ignored@example.com",
    )
    membership = _active_membership()
    result = _service(discount_code).validate_discount_code(
        event_id="evt-1",
        code="member-auto",
        participants_count=1,
        payer_email="member@example.com",
        payer_membership=membership,
        event_price=25,
    )
    assert result.valid is True

    non_member_result = _service(discount_code).validate_discount_code(
        event_id="evt-1",
        code="member-auto",
        participants_count=1,
        payer_email="someone-else@example.com",
        event_price=25,
    )
    assert non_member_result.valid is False
    assert non_member_result.error_message == "Codice sconto non valido per questo account"


def test_find_active_members_only_code_wraps_repository():
    discount_code = _members_only_code()
    service = _service(discount_code)
    assert service.find_active_members_only_code("evt-1") is discount_code
    assert service.find_active_members_only_code("other-event") is None
