import json
import os
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

import pytest

from config.firebase_config import db
from dto.discount_code_dto import CreateDiscountCodeRequestDTO, UpdateDiscountCodeRequestDTO
from dto.preorder import CheckoutParticipantDTO, OrderCaptureDTO, PreOrderCartItemDTO, PreOrderDTO
from errors.service_errors import ConflictError, ValidationError
from models import EventOrder, EventPurchaseAccessType, Membership, PurchaseTypes
from repositories.discount_code_repository import DiscountCodeRepository
from repositories.membership_repository import MembershipRepository
from repositories.order_repository import OrderRepository
from repositories.participant_repository import ParticipantRepository
from repositories.purchase_repository import PurchaseRepository
from services.payments.discount_code_admin_service import DiscountCodeAdminService
from services.payments.discount_code_service import DiscountCodeService
from services.payments.event_payment_service import EventPaymentService


@pytest.fixture(autouse=True)
def _require_firestore_emulator():
    if not os.environ.get("FIRESTORE_EMULATOR_HOST"):
        pytest.skip("Firestore emulator non attivo — FIRESTORE_EMULATOR_HOST non impostato")
    if not getattr(db, "_emulator_host", None):
        pytest.skip("Firestore client non configurato sull'emulatore")


class _FakeOrdersController:
    def __init__(self, order_id: str):
        self.order_id = order_id
        self.create_payload = None

    def orders_create(self, payload):
        self.create_payload = payload
        return SimpleNamespace(
            status_code=201,
            body={
                "id": self.order_id,
                "status": "CREATED",
                "links": [],
            },
        )


class _FakePayPalClient:
    def __init__(self, order_id: str):
        self.orders = _FakeOrdersController(order_id)


@pytest.fixture
def discount_repo():
    return DiscountCodeRepository()


@pytest.fixture
def membership_repo():
    return MembershipRepository()


@pytest.fixture
def order_repo():
    return OrderRepository()


@pytest.fixture
def purchase_repo():
    return PurchaseRepository()


@pytest.fixture
def participant_repo():
    return ParticipantRepository()


@pytest.fixture
def discount_admin_service(discount_repo):
    return DiscountCodeAdminService(discount_code_repository=discount_repo)


@pytest.fixture
def discount_service(discount_repo, membership_repo):
    return DiscountCodeService(
        discount_code_repository=discount_repo,
        membership_repository=membership_repo,
    )


@pytest.fixture
def created_discounts():
    ids = []
    yield ids
    for discount_id in ids:
        try:
            ref = db.collection("discount_codes").document(discount_id)
            for receipt in ref.collection("reservation_receipts").stream():
                receipt.reference.delete()
            ref.delete()
        except Exception:
            pass


def _create_discount(
    service: DiscountCodeAdminService,
    created_ids: list[str],
    event_id: str,
    *,
    code: str,
    discount_type: str = "PERCENTAGE",
    discount_value: float = 50.0,
    max_uses: int = 5,
    restricted_membership_id: str | None = None,
    restricted_email: str | None = None,
):
    dto = CreateDiscountCodeRequestDTO.model_validate(
        {
            "code": code,
            "discountType": discount_type,
            "discountValue": discount_value,
            "maxUses": max_uses,
            "restrictedMembershipId": restricted_membership_id,
            "restrictedEmail": restricted_email,
        }
    )
    response = service.create_discount_code(event_id, dto, admin_uid="admin-test")
    created_ids.append(response.id)
    return response


def _create_members_only_discount(
    service: DiscountCodeAdminService,
    created_ids: list[str],
    event_id: str,
    *,
    discount_type: str = "FIXED_PRICE",
    discount_value: float = 10.0,
    max_uses: int = 1,
):
    dto = CreateDiscountCodeRequestDTO.model_validate(
        {
            "discountType": discount_type,
            "discountValue": discount_value,
            "maxUses": max_uses,
            "membersOnly": True,
        }
    )
    response = service.create_discount_code(event_id, dto, admin_uid="admin-test")
    created_ids.append(response.id)
    return response


def _create_active_member(
    membership_repo: MembershipRepository,
    email: str,
    *,
    name: str = "Mario",
    surname: str = "Rossi",
) -> str:
    # Name/surname must match the checkout participant's own name/surname:
    # run_basic_checks rejects a known member's email submitted under a
    # different declared name as an identity mismatch, unrelated to this
    # plan's members-only logic — keep them in sync here like every other
    # fixture in this module already does for member_record.
    year = datetime.now(timezone.utc).year
    membership = Membership(
        name=name,
        surname=surname,
        email=email,
        phone=f"+3906{uuid4().hex[:8]}",
        birthdate="01-01-1990",
        start_date=datetime.now(timezone.utc).isoformat(),
        end_date=f"31-12-{year}",
        subscription_valid=True,
        membership_years=[year],
    )
    return membership_repo.create_from_model(membership)


def _participant(
    email: str,
    *,
    name: str = "Mario",
    surname: str = "Rossi",
    phone: str | None = None,
    birthdate: str = "01-01-1990",
) -> CheckoutParticipantDTO:
    # A fixed phone would collide across the separate single-participant
    # orders the members-only tests create for the same event (duplicate-
    # contact detection is cross-order, not just within one order's cart) —
    # default to a per-call unique phone, same as every other fixture in
    # this module already does for emails.
    return CheckoutParticipantDTO(
        name=name,
        surname=surname,
        email=email,
        phone=phone or f"+3906{uuid4().hex[:8]}",
        birthdate=birthdate,
    )


def _preorder(event_id: str, participants: list[CheckoutParticipantDTO], discount_code: str | None = None) -> PreOrderDTO:
    return PreOrderDTO(
        cart=[
            PreOrderCartItemDTO(
                eventId=event_id,
                participants=participants,
                discountCode=discount_code,
            )
        ]
    )


def _capture_payload(order_id: str, event_id: str, amount: float, payer_email: str) -> dict:
    return {
        "id": order_id,
        "status": "COMPLETED",
        "payment_source": {
            "paypal": {
                "name": {"given_name": "Mario", "surname": "Rossi"},
                "email_address": payer_email,
            }
        },
        "purchase_units": [
            {
                "reference_id": event_id,
                "payments": {
                    "captures": [
                        {
                            "id": f"CAP-{uuid4().hex[:8]}",
                            "status": "COMPLETED",
                            "final_capture": True,
                            "amount": {"value": f"{amount:.2f}", "currency_code": "EUR"},
                            "create_time": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
                            "seller_receivable_breakdown": {
                                "paypal_fee": {"value": "0.50"},
                                "net_amount": {"value": f"{max(amount - 0.50, 0):.2f}"},
                            },
                        }
                    ]
                },
            }
        ],
    }


def _event_participants_collection(event_id: str):
    return db.collection("participants").document(event_id).collection("participants_event")


def _release_capacity_holds(event_id: str) -> None:
    # An uncaptured create_order_event leaves a live capacity reservation that
    # blocks deleting the member who booked it (membership_integrity's
    # assert_no_active_holds). The create_event fixture already purges these
    # on its own teardown, but that runs AFTER this module's test bodies —
    # which delete their own membership fixtures inline — so tests that
    # create a member and never capture must release holds first themselves.
    for hold in db.collection("event_capacity").document(event_id).collection("reservations").stream():
        hold.reference.delete()


def _cleanup_event_flow(event_id: str, order_id: str | None = None, purchase_id: str | None = None):
    for snap in _event_participants_collection(event_id).stream():
        snap.reference.delete()
    if purchase_id:
        db.collection("purchases").document(purchase_id).delete()
    for snap in db.collection("purchases").where("event_id", "==", event_id).stream():
        snap.reference.delete()
    if order_id:
        db.collection("orders").document(order_id).delete()


def _force_delete_membership(membership_repo: MembershipRepository, membership_id: str | None) -> None:
    # A member whose checkout actually captured now has real purchase/
    # attendance history on their membership doc, and membership_repo.delete
    # correctly refuses to remove that (same integrity rule other tests in
    # this file already rely on). For test teardown only, bypass that rule
    # directly — a real admin deletion path is not under test here.
    if not membership_id:
        return
    try:
        membership_repo.delete(membership_id)
    except ConflictError:
        db.collection("memberships").document(membership_id).delete()


@pytest.mark.integration
def test_discount_code_admin_crud_uniqueness_and_soft_delete(
    create_event,
    discount_admin_service,
    discount_repo,
    created_discounts,
):
    event_id = create_event(price=20.0, fee=1.0)

    created = _create_discount(
        discount_admin_service,
        created_discounts,
        event_id,
        code=" mcp50 ",
        discount_type="PERCENTAGE",
        discount_value=50,
        max_uses=3,
    )

    assert created.code == "MCP50"
    assert created.used_count == 0
    assert created.is_active is True

    by_code = discount_repo.get_by_code_and_event("mcp50", event_id)
    assert by_code is not None
    assert by_code.id == created.id
    assert by_code.code == "MCP50"

    listed = discount_admin_service.list_discount_codes(event_id)
    assert [item.id for item in listed] == [created.id]

    with pytest.raises(ConflictError):
        _create_discount(
            discount_admin_service,
            created_discounts,
            event_id,
            code="MCP50",
            discount_type="PERCENTAGE",
            discount_value=25,
            max_uses=1,
        )

    updated = discount_admin_service.update_discount_code(
        created.id,
        UpdateDiscountCodeRequestDTO.model_validate({"maxUses": 5, "discountValue": 40}),
        admin_uid="admin-test",
    )
    assert updated.max_uses == 5
    assert updated.discount_value == 40

    disabled = discount_admin_service.disable_discount_code(created.id, admin_uid="admin-test")
    assert disabled.is_active is False


@pytest.mark.integration
def test_validate_discount_code_use_cases_against_firestore(
    create_event,
    discount_admin_service,
    discount_service,
    membership_repo,
    created_discounts,
):
    event_id = create_event(price=25.0, fee=1.0)
    member = Membership(
        name="Giulia",
        surname="Verdi",
        email="member-discount@example.com",
        phone="+390000000001",
        birthdate="01-01-1990",
        start_date=datetime.now(timezone.utc).isoformat(),
        end_date=f"31-12-{datetime.now(timezone.utc).year}",
        subscription_valid=True,
    )
    membership_id = membership_repo.create_from_model(member)
    membership_restricted = None

    try:
        valid = _create_discount(
            discount_admin_service,
            created_discounts,
            event_id,
            code="fixedprice",
            discount_type="FIXED_PRICE",
            discount_value=10,
            max_uses=2,
        )
        inactive = _create_discount(
            discount_admin_service,
            created_discounts,
            event_id,
            code="off",
            discount_type="FIXED",
            discount_value=5,
            max_uses=2,
        )
        discount_admin_service.disable_discount_code(inactive.id, admin_uid="admin-test")
        exhausted = _create_discount(
            discount_admin_service,
            created_discounts,
            event_id,
            code="done",
            discount_type="FIXED",
            discount_value=5,
            max_uses=1,
        )
        db.collection("discount_codes").document(exhausted.id).update({"usedCount": 1})
        email_restricted = _create_discount(
            discount_admin_service,
            created_discounts,
            event_id,
            code="emailonly",
            discount_type="PERCENTAGE",
            discount_value=20,
            max_uses=2,
            restricted_email="allowed@example.com",
        )
        membership_restricted = _create_discount(
            discount_admin_service,
            created_discounts,
            event_id,
            code="memberonly",
            discount_type="FIXED",
            discount_value=5,
            max_uses=2,
            restricted_membership_id=membership_id,
        )

        assert discount_service.validate_discount_code(
            event_id=event_id,
            code="missing",
            participants_count=1,
            payer_email="buyer@example.com",
            event_price=25,
        ).error_message == "Codice sconto non valido"
        assert discount_service.validate_discount_code(
            event_id=event_id,
            code=inactive.code,
            participants_count=1,
            payer_email="buyer@example.com",
            event_price=25,
        ).error_message == "Codice sconto non più disponibile"
        assert discount_service.validate_discount_code(
            event_id=event_id,
            code=exhausted.code,
            participants_count=1,
            payer_email="buyer@example.com",
            event_price=25,
        ).error_message == "Codice sconto non più disponibile"
        assert discount_service.validate_discount_code(
            event_id=event_id,
            code=valid.code,
            participants_count=2,
            payer_email="buyer@example.com",
            event_price=25,
        ).error_message == "Il codice sconto è valido solo per acquisti singoli"
        assert discount_service.validate_discount_code(
            event_id=event_id,
            code=email_restricted.code,
            participants_count=1,
            payer_email="denied@example.com",
            event_price=25,
        ).error_message == "Codice sconto non disponibile per questa email"
        assert discount_service.validate_discount_code(
            event_id=event_id,
            code=membership_restricted.code,
            participants_count=1,
            payer_email="other@example.com",
            payer_membership_id=membership_id,
            event_price=25,
        ).error_message == "Codice sconto non disponibile per questo account"

        success = discount_service.validate_discount_code(
            event_id=event_id,
            code=" fixedprice ",
            participants_count=1,
            payer_email="buyer@example.com",
            event_price=25,
        )
        assert success.valid is True
        assert success.discount_code_id == valid.id
        assert success.discount_type == "FIXED_PRICE"
        assert success.final_price == 10.0
        assert success.discount_amount == 15.0

        membership_success = discount_service.validate_discount_code(
            event_id=event_id,
            code=membership_restricted.code,
            participants_count=1,
            payer_email="member-discount@example.com",
            payer_membership_id=membership_id,
            event_price=25,
        )
        assert membership_success.valid is True
    finally:
        # membership_restricted references membership_id via restrictedMembershipId;
        # the membership repository refuses to delete a member who is still referenced,
        # so that discount code must be removed first (created_discounts' own teardown
        # runs after this function returns, too late for this delete to succeed).
        # membership_restricted is only assigned partway through the try block above,
        # so an earlier failure there must not mask itself behind an UnboundLocalError
        # here, nor leave the membership undeleted.
        if membership_restricted is not None:
            db.collection("discount_codes").document(membership_restricted.id).delete()
        membership_repo.delete(membership_id)


@pytest.mark.integration
def test_create_order_event_with_discount_stores_staging_order_fields(
    create_event,
    discount_admin_service,
    order_repo,
    created_discounts,
):
    event_id = create_event(price=25.0, fee=1.5)
    discount = _create_discount(
        discount_admin_service,
        created_discounts,
        event_id,
        code="mcp50",
        discount_type="PERCENTAGE",
        discount_value=50,
        max_uses=5,
    )
    order_id = f"ORDER-DISCOUNT-{uuid4().hex[:8]}"
    fake_paypal = _FakePayPalClient(order_id)
    service = EventPaymentService(paypal_client=fake_paypal)

    try:
        with patch("services.payments.event_payment_service.ApiHelper.json_serialize", side_effect=lambda body: json.dumps(body)):
            result = service.create_order_event(
                _preorder(event_id, [_participant("buyer-create@example.com")], discount_code="mcp50")
            )

        assert result.id == order_id
        amount = fake_paypal.orders.create_payload["body"].purchase_units[0].amount.value
        assert amount == "14.00"

        stored = order_repo.get_model(order_id)
        assert stored is not None
        assert stored.total == 14.0
        assert stored.event_price == 25.0
        assert stored.event_fee == 1.5
        assert stored.discount_code_id == discount.id
        assert stored.discount_code == "MCP50"
        assert stored.discount_amount == 12.5
        assert stored.original_price == 25.0

        raw = db.collection("orders").document(order_id).get().to_dict()
        assert raw["discountCodeId"] == discount.id
        assert raw["discountCode"] == "MCP50"
        assert raw["discountAmount"] == 12.5
        assert raw["originalPrice"] == 25.0
    finally:
        _cleanup_event_flow(event_id, order_id=order_id)


@pytest.mark.integration
def test_create_order_event_rejects_discount_that_would_make_negative_price(
    create_event,
    discount_repo,
):
    event_id = create_event(price=8.0, fee=1.0)
    discount = discount_repo.create(
        event_id,
        {
            "code": "TOO-MUCH",
            "discount_type": "FIXED",
            "discount_value": 10,
            "max_uses": 2,
        },
        admin_uid="admin-test",
    )

    try:
        service = EventPaymentService(paypal_client=_FakePayPalClient(f"ORDER-NEG-{uuid4().hex[:8]}"))
        with pytest.raises(ValidationError, match="Codice sconto non valido per questo importo"):
            service.create_order_event(
                _preorder(event_id, [_participant("buyer-negative@example.com")], discount_code=discount.code)
            )
    finally:
        db.collection("discount_codes").document(discount.id).delete()
        _cleanup_event_flow(event_id)


@pytest.mark.integration
def test_capture_order_event_persists_discount_fields_on_purchase_and_participant(
    create_event,
    discount_admin_service,
    order_repo,
    purchase_repo,
    participant_repo,
    discount_repo,
    created_discounts,
):
    event_id = create_event(price=25.0, fee=1.5)
    discount = _create_discount(
        discount_admin_service,
        created_discounts,
        event_id,
        code="final10",
        discount_type="FIXED_PRICE",
        discount_value=10,
        max_uses=2,
    )
    order_id = f"ORDER-CAPTURE-{uuid4().hex[:8]}"
    buyer_email = "buyer-capture@example.com"
    service = EventPaymentService(paypal_client=_FakePayPalClient(order_id))
    purchase_id = None

    try:
        with patch("services.payments.event_payment_service.ApiHelper.json_serialize", side_effect=lambda body: json.dumps(body)):
            service.create_order_event(_preorder(event_id, [_participant(buyer_email)], discount_code="final10"))

        stored = order_repo.get_model(order_id)
        assert stored is not None
        assert stored.total == 11.5
        assert stored.discount_amount == 15.0
        assert stored.original_price == 25.0

        capture_data = _capture_payload(order_id, event_id, amount=11.5, payer_email=buyer_email)
        with patch.object(service, "capture_paypal_order", return_value=capture_data):
            result = service.capture_order_event(OrderCaptureDTO(orderId=order_id))

        purchase_id = result.purchase_id
        assert purchase_id
        terminal_order = order_repo.get_model(order_id)
        assert terminal_order.captured is True
        assert terminal_order.order_status == "COMPLETED"
        assert terminal_order.purchase_id == purchase_id
        with patch.object(service, "capture_paypal_order") as capture:
            retry = service.capture_order_event(OrderCaptureDTO(orderId=order_id))
        assert retry.purchase_id == purchase_id
        capture.assert_not_called()

        discount_after = discount_repo.get_by_id(discount.id)
        assert discount_after is not None
        assert discount_after.used_count == 1

        purchase = purchase_repo.get_model(purchase_id)
        assert purchase is not None
        assert purchase.event_id == event_id
        assert purchase.amount_total == "11.50"
        assert purchase.event_purchase_type == EventPurchaseAccessType.PUBLIC
        assert purchase.discount_code_id == discount.id
        assert purchase.discount_code == "FINAL10"
        assert purchase.discount_amount == 15.0
        assert purchase.participants_count == 1

        purchase_raw = db.collection("purchases").document(purchase_id).get().to_dict()
        assert purchase_raw["discountCodeId"] == discount.id
        assert purchase_raw["discountCode"] == "FINAL10"
        assert purchase_raw["discountAmount"] == 15.0
        assert purchase_raw["amount_total"] == "11.50"
        assert purchase_raw["eventPurchaseType"] == EventPurchaseAccessType.PUBLIC.value

        participants = participant_repo.list(event_id)
        assert len(participants) == 1
        participant = participants[0]
        assert participant.purchase_id == purchase_id
        assert participant.email == buyer_email
        assert participant.price == 10.0
        assert participant.price_original == 25.0
        assert participant.discount_code_id == discount.id
        assert participant.discount_code == "FINAL10"

        participant_raw = _event_participants_collection(event_id).document(participant.id).get().to_dict()
        assert participant_raw["purchase_id"] == purchase_id
        assert participant_raw["price"] == 10.0
        assert participant_raw["priceOriginal"] == 25.0
        assert participant_raw["discountCodeId"] == discount.id
        assert participant_raw["discountCode"] == "FINAL10"
        assert "discountAmount" not in participant_raw
    finally:
        _cleanup_event_flow(event_id, order_id=order_id, purchase_id=purchase_id)


@pytest.mark.integration
def test_capture_order_event_rejects_exhausted_discount_race_without_purchase_or_participant(
    create_event,
    discount_admin_service,
    order_repo,
    purchase_repo,
    participant_repo,
    discount_repo,
    created_discounts,
):
    event_id = create_event(price=20.0, fee=1.0)
    discount = _create_discount(
        discount_admin_service,
        created_discounts,
        event_id,
        code="race",
        discount_type="PERCENTAGE",
        discount_value=50,
        max_uses=1,
    )
    order_id = f"ORDER-RACE-{uuid4().hex[:8]}"
    buyer_email = "buyer-race@example.com"
    service = EventPaymentService(paypal_client=_FakePayPalClient(order_id))

    try:
        with patch("services.payments.event_payment_service.ApiHelper.json_serialize", side_effect=lambda body: json.dumps(body)):
            service.create_order_event(_preorder(event_id, [_participant(buyer_email)], discount_code="race"))

        db.collection("discount_codes").document(discount.id).update({"usedCount": 1})
        capture_data = _capture_payload(order_id, event_id, amount=11.0, payer_email=buyer_email)
        with patch.object(service, "capture_paypal_order", return_value=capture_data) as capture:
            with pytest.raises(ConflictError, match="Codice sconto esaurito"):
                service.capture_order_event(OrderCaptureDTO(orderId=order_id))

        capture.assert_not_called()
        assert not order_repo.get_model(order_id).captured
        assert discount_repo.get_by_id(discount.id).used_count == 1
        assert list(purchase_repo.list_models_by_ref_id(event_id)) == []
        assert participant_repo.list(event_id) == []
        assert order_repo.get_model(order_id) is not None
    finally:
        _cleanup_event_flow(event_id, order_id=order_id)


@pytest.mark.integration
def test_members_only_code_auto_applies_for_active_member_without_typed_code(
    create_event,
    discount_admin_service,
    membership_repo,
    order_repo,
    created_discounts,
):
    event_id = create_event(price=25.0, fee=1.5)
    discount = _create_members_only_discount(
        discount_admin_service,
        created_discounts,
        event_id,
        discount_type="FIXED_PRICE",
        discount_value=10.0,
        max_uses=1,
    )
    buyer_email = f"member-auto-{uuid4().hex[:8]}@example.com"
    membership_id = _create_active_member(membership_repo, buyer_email)
    order_id = f"ORDER-MEMBERS-AUTO-{uuid4().hex[:8]}"
    service = EventPaymentService(paypal_client=_FakePayPalClient(order_id))

    try:
        with patch("services.payments.event_payment_service.ApiHelper.json_serialize", side_effect=lambda body: json.dumps(body)):
            result = service.create_order_event(_preorder(event_id, [_participant(buyer_email)]))

        assert result.id == order_id
        stored = order_repo.get_model(order_id)
        assert stored is not None
        # 10.0 FIXED_PRICE discount + 1.5 event fee, with no discount code typed.
        assert stored.total == 11.5
        assert stored.discount_code_id == discount.id
        assert stored.discount_code == discount.code
        assert stored.original_price == 25.0
    finally:
        _release_capacity_holds(event_id)
        _force_delete_membership(membership_repo, membership_id)
        _cleanup_event_flow(event_id, order_id=order_id)


@pytest.mark.integration
def test_members_only_code_does_not_apply_for_non_member_without_typed_code(
    create_event,
    discount_admin_service,
    order_repo,
    created_discounts,
):
    event_id = create_event(price=25.0, fee=1.5)
    _create_members_only_discount(
        discount_admin_service,
        created_discounts,
        event_id,
        discount_type="FIXED_PRICE",
        discount_value=10.0,
        max_uses=1,
    )
    buyer_email = f"non-member-{uuid4().hex[:8]}@example.com"
    order_id = f"ORDER-MEMBERS-NONMEMBER-{uuid4().hex[:8]}"
    service = EventPaymentService(paypal_client=_FakePayPalClient(order_id))

    try:
        with patch("services.payments.event_payment_service.ApiHelper.json_serialize", side_effect=lambda body: json.dumps(body)):
            service.create_order_event(_preorder(event_id, [_participant(buyer_email)]))

        stored = order_repo.get_model(order_id)
        assert stored is not None
        assert stored.total == 26.5
        assert stored.discount_code_id is None
        assert stored.discount_code is None
    finally:
        _cleanup_event_flow(event_id, order_id=order_id)


@pytest.mark.integration
def test_members_only_code_manually_typed_guess_is_rejected_for_non_member(
    create_event,
    discount_admin_service,
    order_repo,
    created_discounts,
):
    """Global Constraint 4: even if a non-member somehow obtained the real,
    server-generated code string (never shown to the public) and typed it
    manually, validate_discount_code must still reject them — the cap and
    membership check apply regardless of which path (auto or manual-typed)
    reaches the code. This exercises the SAME call site as the auto-detect
    path, just with cart_item.discount_code explicitly set."""
    event_id = create_event(price=25.0, fee=1.5)
    discount = _create_members_only_discount(
        discount_admin_service,
        created_discounts,
        event_id,
        discount_type="FIXED_PRICE",
        discount_value=10.0,
        max_uses=1,
    )
    buyer_email = f"guesser-{uuid4().hex[:8]}@example.com"
    order_id = f"ORDER-MEMBERS-GUESS-{uuid4().hex[:8]}"
    service = EventPaymentService(paypal_client=_FakePayPalClient(order_id))

    try:
        with patch("services.payments.event_payment_service.ApiHelper.json_serialize", side_effect=lambda body: json.dumps(body)):
            with pytest.raises(ValidationError, match="Codice sconto non valido per questo account"):
                service.create_order_event(
                    _preorder(event_id, [_participant(buyer_email)], discount_code=discount.code)
                )

        # Rejected before an order was ever staged: no discount, no order.
        assert order_repo.get_model(order_id) is None
    finally:
        _cleanup_event_flow(event_id, order_id=order_id)


@pytest.mark.integration
def test_members_only_code_does_not_apply_to_group_even_with_active_member(
    create_event,
    discount_admin_service,
    membership_repo,
    order_repo,
    created_discounts,
):
    event_id = create_event(price=25.0, fee=1.5)
    _create_members_only_discount(
        discount_admin_service,
        created_discounts,
        event_id,
        discount_type="FIXED_PRICE",
        discount_value=10.0,
        max_uses=5,
    )
    member_email = f"member-group-{uuid4().hex[:8]}@example.com"
    membership_id = _create_active_member(membership_repo, member_email)
    other_email = f"plus-one-{uuid4().hex[:8]}@example.com"
    order_id = f"ORDER-MEMBERS-GROUP-{uuid4().hex[:8]}"
    service = EventPaymentService(paypal_client=_FakePayPalClient(order_id))

    try:
        with patch("services.payments.event_payment_service.ApiHelper.json_serialize", side_effect=lambda body: json.dumps(body)):
            service.create_order_event(
                _preorder(event_id, [_participant(member_email), _participant(other_email, name="Anna", surname="Bianchi")])
            )

        stored = order_repo.get_model(order_id)
        assert stored is not None
        # Pre-existing, accepted single-participant constraint on discount codes
        # also applies to the members-only auto-detect path: a group never gets
        # the discount even when one participant is an active member.
        assert stored.total == 53.0
        assert stored.discount_code_id is None
    finally:
        _release_capacity_holds(event_id)
        _force_delete_membership(membership_repo, membership_id)
        _cleanup_event_flow(event_id, order_id=order_id)


@pytest.mark.integration
def test_members_only_code_cap_enforced_across_separate_checkouts(
    create_event,
    discount_admin_service,
    membership_repo,
    order_repo,
    discount_repo,
    created_discounts,
):
    event_id = create_event(price=20.0, fee=1.0)
    discount = _create_members_only_discount(
        discount_admin_service,
        created_discounts,
        event_id,
        discount_type="PERCENTAGE",
        discount_value=50.0,
        max_uses=1,
    )
    first_email = f"member-first-{uuid4().hex[:8]}@example.com"
    second_email = f"member-second-{uuid4().hex[:8]}@example.com"
    first_membership_id = _create_active_member(membership_repo, first_email)
    second_membership_id = _create_active_member(membership_repo, second_email)

    first_order_id = f"ORDER-MEMBERS-CAP-1-{uuid4().hex[:8]}"
    second_order_id = f"ORDER-MEMBERS-CAP-2-{uuid4().hex[:8]}"
    first_service = EventPaymentService(paypal_client=_FakePayPalClient(first_order_id))
    second_service = EventPaymentService(paypal_client=_FakePayPalClient(second_order_id))

    try:
        with patch("services.payments.event_payment_service.ApiHelper.json_serialize", side_effect=lambda body: json.dumps(body)):
            first_service.create_order_event(_preorder(event_id, [_participant(first_email)]))

        first_stored = order_repo.get_model(first_order_id)
        assert first_stored.discount_code_id == discount.id
        capture_data = _capture_payload(first_order_id, event_id, amount=11.0, payer_email=first_email)
        with patch.object(first_service, "capture_paypal_order", return_value=capture_data):
            first_service.capture_order_event(OrderCaptureDTO(orderId=first_order_id))

        assert discount_repo.get_by_id(discount.id).used_count == 1

        # The cap is now exhausted: the repository's find_active_members_only
        # no longer surfaces this code, so a second otherwise-eligible active
        # member checks out at full price with no code attached at all.
        with patch("services.payments.event_payment_service.ApiHelper.json_serialize", side_effect=lambda body: json.dumps(body)):
            second_service.create_order_event(_preorder(event_id, [_participant(second_email)]))

        second_stored = order_repo.get_model(second_order_id)
        assert second_stored.discount_code_id is None
        assert second_stored.total == 21.0
    finally:
        _release_capacity_holds(event_id)
        _force_delete_membership(membership_repo, first_membership_id)
        _force_delete_membership(membership_repo, second_membership_id)
        _cleanup_event_flow(event_id, order_id=first_order_id, purchase_id=None)
        _cleanup_event_flow(event_id, order_id=second_order_id, purchase_id=None)


@pytest.mark.integration
def test_members_only_code_last_slot_race_never_oversells_the_cap(
    create_event,
    discount_admin_service,
    membership_repo,
    order_repo,
    discount_repo,
    created_discounts,
):
    """Two create_order_event calls both auto-detect the LAST members-only
    slot (the quick is_active/used_count check at validation time is not
    itself a reservation). The hard guarantee lives in reserve_usage, which
    is only reached at capture — so the race that matters is two genuinely
    concurrent capture_order_event calls against the real emulator, not two
    sequential create_order_event calls. Real threads, synchronized with a
    barrier so both call capture_order_event as close to simultaneously as
    possible, exercise reserve_usage's own optimistic-concurrency retry path
    (the same primitive tests/unit/repositories/test_discount_reservations.py
    proves safe via injected contention) under actual concurrent access —
    proving the new selection code doesn't weaken that guarantee: only one
    capture can ever keep the discounted price, the other is rejected,
    the cap is never oversold."""
    event_id = create_event(price=20.0, fee=1.0)
    discount = _create_members_only_discount(
        discount_admin_service,
        created_discounts,
        event_id,
        discount_type="PERCENTAGE",
        discount_value=50.0,
        max_uses=1,
    )
    racer_a_email = f"racer-a-{uuid4().hex[:8]}@example.com"
    racer_b_email = f"racer-b-{uuid4().hex[:8]}@example.com"
    membership_a_id = _create_active_member(membership_repo, racer_a_email)
    membership_b_id = _create_active_member(membership_repo, racer_b_email)

    order_a_id = f"ORDER-MEMBERS-RACE-A-{uuid4().hex[:8]}"
    order_b_id = f"ORDER-MEMBERS-RACE-B-{uuid4().hex[:8]}"
    service_a = EventPaymentService(paypal_client=_FakePayPalClient(order_a_id))
    service_b = EventPaymentService(paypal_client=_FakePayPalClient(order_b_id))

    try:
        with patch("services.payments.event_payment_service.ApiHelper.json_serialize", side_effect=lambda body: json.dumps(body)):
            service_a.create_order_event(_preorder(event_id, [_participant(racer_a_email)]))
            service_b.create_order_event(_preorder(event_id, [_participant(racer_b_email)]))

        # Both raced past the soft check and both staged orders show the
        # discounted total — this is the existing, accepted behavior shared
        # with manual codes (the hard guarantee lives in reserve_usage at
        # capture time, not in this quick validation).
        order_a_stored = order_repo.get_model(order_a_id)
        order_b_stored = order_repo.get_model(order_b_id)
        assert order_a_stored.discount_code_id == discount.id
        assert order_b_stored.discount_code_id == discount.id

        capture_a = _capture_payload(order_a_id, event_id, amount=11.0, payer_email=racer_a_email)
        capture_b = _capture_payload(order_b_id, event_id, amount=11.0, payer_email=racer_b_email)

        barrier = threading.Barrier(2)
        results: dict = {}

        def _race_capture(service, order_id, capture_payload, key):
            barrier.wait(timeout=5)
            with patch.object(service, "capture_paypal_order", return_value=capture_payload):
                try:
                    service.capture_order_event(OrderCaptureDTO(orderId=order_id))
                    results[key] = ("ok", None)
                except Exception as exc:  # noqa: BLE001 - captured to assert on below
                    results[key] = ("error", exc)

        with ThreadPoolExecutor(max_workers=2) as executor:
            future_a = executor.submit(_race_capture, service_a, order_a_id, capture_a, "a")
            future_b = executor.submit(_race_capture, service_b, order_b_id, capture_b, "b")
            future_a.result(timeout=10)
            future_b.result(timeout=10)

        outcomes = [results["a"], results["b"]]
        successes = [outcome for outcome in outcomes if outcome[0] == "ok"]
        failures = [outcome for outcome in outcomes if outcome[0] == "error"]
        # Exactly one genuinely-concurrent capture ever keeps the discount;
        # the other is rejected by the real reservation primitive — never
        # both, never neither (no oversell, no wrongful double rejection).
        assert len(successes) == 1
        assert len(failures) == 1
        assert isinstance(failures[0][1], ConflictError)
        assert "esaurito" in str(failures[0][1])

        assert discount_repo.get_by_id(discount.id).used_count == 1
        captured_flags = sorted(
            [order_repo.get_model(order_a_id).captured, order_repo.get_model(order_b_id).captured]
        )
        assert captured_flags == [False, True]
    finally:
        _release_capacity_holds(event_id)
        _force_delete_membership(membership_repo, membership_a_id)
        _force_delete_membership(membership_repo, membership_b_id)
        _cleanup_event_flow(event_id, order_id=order_a_id, purchase_id=None)
        _cleanup_event_flow(event_id, order_id=order_b_id, purchase_id=None)


@pytest.mark.integration
def test_event_with_no_discount_codes_is_unaffected_for_member_and_non_member(
    create_event,
    membership_repo,
    order_repo,
):
    """Dormancy regression (Global Constraint 1): an event with zero discount
    codes at all must produce exactly the same total today as before any of
    this plan's changes, for both an active member and a non-member."""
    event_id = create_event(price=25.0, fee=1.5)
    member_email = f"dormant-member-{uuid4().hex[:8]}@example.com"
    membership_id = _create_active_member(membership_repo, member_email)
    non_member_email = f"dormant-nonmember-{uuid4().hex[:8]}@example.com"

    member_order_id = f"ORDER-DORMANT-MEMBER-{uuid4().hex[:8]}"
    non_member_order_id = f"ORDER-DORMANT-NONMEMBER-{uuid4().hex[:8]}"
    member_service = EventPaymentService(paypal_client=_FakePayPalClient(member_order_id))
    non_member_service = EventPaymentService(paypal_client=_FakePayPalClient(non_member_order_id))

    try:
        with patch("services.payments.event_payment_service.ApiHelper.json_serialize", side_effect=lambda body: json.dumps(body)):
            member_service.create_order_event(_preorder(event_id, [_participant(member_email)]))
            non_member_service.create_order_event(_preorder(event_id, [_participant(non_member_email)]))

        member_stored = order_repo.get_model(member_order_id)
        non_member_stored = order_repo.get_model(non_member_order_id)
        assert member_stored.total == 26.5
        assert non_member_stored.total == 26.5
        assert member_stored.discount_code_id is None
        assert non_member_stored.discount_code_id is None
    finally:
        _release_capacity_holds(event_id)
        _force_delete_membership(membership_repo, membership_id)
        _cleanup_event_flow(event_id, order_id=member_order_id, purchase_id=None)
        _cleanup_event_flow(event_id, order_id=non_member_order_id, purchase_id=None)


@pytest.mark.integration
def test_members_only_auto_applied_code_fails_open_when_price_drops_below_fixed_price(
    create_event,
    discount_admin_service,
    membership_repo,
    order_repo,
    created_discounts,
):
    """I-1 (final whole-branch review): if an admin lowers the event price
    after a members-only FIXED_PRICE code was created, apply_discount now
    raises for that code at validation time ("Codice sconto non valido per
    questo importo"). Because the customer typed nothing, this must never
    block checkout — it must fail open to the (now lower) full price, exactly
    as if no members-only code had ever been found."""
    event_id = create_event(price=25.0, fee=1.5)
    _create_members_only_discount(
        discount_admin_service,
        created_discounts,
        event_id,
        discount_type="FIXED_PRICE",
        discount_value=10.0,
        max_uses=1,
    )
    buyer_email = f"member-pricedrop-{uuid4().hex[:8]}@example.com"
    membership_id = _create_active_member(membership_repo, buyer_email)
    # Simulate an admin lowering the event price after the code was created,
    # below the FIXED_PRICE value, so apply_discount will now raise for it.
    db.collection("events").document(event_id).update({"price": 5.0})
    order_id = f"ORDER-MEMBERS-PRICEDROP-{uuid4().hex[:8]}"
    service = EventPaymentService(paypal_client=_FakePayPalClient(order_id))

    try:
        with patch("services.payments.event_payment_service.ApiHelper.json_serialize", side_effect=lambda body: json.dumps(body)):
            result = service.create_order_event(_preorder(event_id, [_participant(buyer_email)]))

        assert result.id == order_id
        stored = order_repo.get_model(order_id)
        assert stored is not None
        # Full (now-lowered) price + fee, no discount applied — checkout
        # proceeds exactly as if the members-only code had never been found.
        assert stored.total == 6.5
        assert stored.discount_code_id is None
        assert stored.discount_code is None
    finally:
        _release_capacity_holds(event_id)
        _force_delete_membership(membership_repo, membership_id)
        _cleanup_event_flow(event_id, order_id=order_id)


@pytest.mark.integration
def test_members_only_code_does_not_auto_apply_when_birthdate_does_not_match(
    create_event,
    discount_admin_service,
    membership_repo,
    order_repo,
    created_discounts,
):
    """I-2 (final whole-branch review): the owner's membership-verification
    requirement is email + name + surname + birthdate. A participant whose
    email/name/surname match an active membership but whose submitted
    birthdate does not match the stored one must not get the members-only
    discount auto-applied — full price, no error."""
    event_id = create_event(price=25.0, fee=1.5)
    _create_members_only_discount(
        discount_admin_service,
        created_discounts,
        event_id,
        discount_type="FIXED_PRICE",
        discount_value=10.0,
        max_uses=1,
    )
    buyer_email = f"member-birthmismatch-{uuid4().hex[:8]}@example.com"
    membership_id = _create_active_member(membership_repo, buyer_email)  # birthdate 01-01-1990
    order_id = f"ORDER-MEMBERS-BIRTHMISMATCH-{uuid4().hex[:8]}"
    service = EventPaymentService(paypal_client=_FakePayPalClient(order_id))

    try:
        with patch("services.payments.event_payment_service.ApiHelper.json_serialize", side_effect=lambda body: json.dumps(body)):
            service.create_order_event(
                _preorder(event_id, [_participant(buyer_email, birthdate="02-02-1992")])
            )

        stored = order_repo.get_model(order_id)
        assert stored is not None
        assert stored.total == 26.5
        assert stored.discount_code_id is None
        assert stored.discount_code is None
    finally:
        _release_capacity_holds(event_id)
        _force_delete_membership(membership_repo, membership_id)
        _cleanup_event_flow(event_id, order_id=order_id)


@pytest.mark.integration
def test_members_only_code_manually_typed_is_rejected_for_birthdate_mismatch(
    create_event,
    discount_admin_service,
    membership_repo,
    order_repo,
    created_discounts,
):
    """I-2, manual path: mirrors
    test_members_only_code_manually_typed_guess_is_rejected_for_non_member,
    but for the SAME account typing the real code with a birthdate that does
    not match their own stored membership record. Must be rejected the same
    way a non-member's guess already is."""
    event_id = create_event(price=25.0, fee=1.5)
    discount = _create_members_only_discount(
        discount_admin_service,
        created_discounts,
        event_id,
        discount_type="FIXED_PRICE",
        discount_value=10.0,
        max_uses=1,
    )
    buyer_email = f"member-birthmismatch-typed-{uuid4().hex[:8]}@example.com"
    membership_id = _create_active_member(membership_repo, buyer_email)
    order_id = f"ORDER-MEMBERS-BIRTHMISMATCH-TYPED-{uuid4().hex[:8]}"
    service = EventPaymentService(paypal_client=_FakePayPalClient(order_id))

    try:
        with patch("services.payments.event_payment_service.ApiHelper.json_serialize", side_effect=lambda body: json.dumps(body)):
            with pytest.raises(ValidationError, match="Codice sconto non valido per questo account"):
                service.create_order_event(
                    _preorder(
                        event_id,
                        [_participant(buyer_email, birthdate="02-02-1992")],
                        discount_code=discount.code,
                    )
                )

        assert order_repo.get_model(order_id) is None
    finally:
        _release_capacity_holds(event_id)
        _force_delete_membership(membership_repo, membership_id)
        _cleanup_event_flow(event_id, order_id=order_id)
