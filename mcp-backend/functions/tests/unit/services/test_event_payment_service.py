import json
import datetime
from types import SimpleNamespace

import pytest
from tests.utils import DummyCapacityRepository
from pydantic import ValidationError as PydanticValidationError

from dto import CheckoutParticipantDTO, OrderCaptureDTO, PreOrderCartItemDTO, PreOrderDTO
from models import Event, EventOrder, EventPurchaseAccessType, Membership, MembershipRef, PurchaseTypes
from services.payments.event_payment_service import EventPaymentService
from errors.service_errors import ConflictError, ExternalServiceError, NotFoundError, ValidationError
from domain.participant_rules import CONTACT_PROBLEM, ParticipantCheckResult


class _DummyOrdersController:
    def __init__(self, create_response=None, capture_response=None):
        self._create_response = create_response
        self._capture_response = capture_response
        self.capture_requests = []

    def orders_create(self, payload):
        return self._create_response

    def orders_capture(self, payload):
        self.capture_requests.append(dict(payload))
        return self._capture_response


class _DummyOrderRepo:
    def __init__(self, order_data=None):
        self.saved = []
        self.deleted = []
        self.status_updates = []
        self.captured_updates = []
        self.purchase_updates = []
        self.order_data = order_data

    def save(self, order_id, order):
        self.saved.append((order_id, order))

    def get(self, order_id):
        return self.order_data

    def get_model(self, order_id):
        if isinstance(self.order_data, EventOrder):
            return self.order_data
        if isinstance(self.order_data, dict):
            return EventOrder.from_firestore(self.order_data, order_id)
        return self.order_data

    def delete(self, order_id):
        self.deleted.append(order_id)

    def update_status(self, order_id, status):
        self.status_updates.append((order_id, status))

    def mark_capture_started(self, order_id):
        pass

    def mark_captured(self, order_id, payment_method):
        self.captured_updates.append((order_id, payment_method))
        self.status_updates.append((order_id, "PAYMENT_CAPTURED"))

    def set_purchase_id(self, order_id, purchase_id):
        self.purchase_updates.append((order_id, purchase_id))
        self.status_updates.append((order_id, "PURCHASE_CREATED"))


class _DummyEventRepo:
    def __init__(self, model=None):
        self.model = model

    def get_model(self, event_id):
        return self.model


class _DummyMembershipSettingsRepo:
    def __init__(self, fee=None):
        self.fee = fee

    def get_price_by_year(self, year):
        return self.fee


class _DummyPurchaseRepo:
    def __init__(self):
        self.created = []
        self.updated = []

    def create(self, purchase):
        self.created.append(purchase)
        return "pur-1"

    def create_for_order(self, purchase):
        return self.create(purchase)

    def create_from_model(self, purchase):
        return self.create(purchase)

    def update_participants(self, purchase_id, participants_count, membership_ids):
        self.updated.append((purchase_id, participants_count, membership_ids))


class _DummyMembershipRepo:
    def __init__(self):
        self.appended = []
        self.updated = []
        self.created = []
        self.attended = []
        self.models_by_email = {}

    def find_by_email(self, email):
        return self.models_by_email.get(email)

    def find_by_phone(self, phone):
        return getattr(self, "models_by_phone", {}).get(phone)

    def update_from_model(self, membership_id, dto):
        self.updated.append((membership_id, dto))

    def append_purchase(self, membership_id, purchase_id):
        self.appended.append((membership_id, purchase_id))

    def create_from_model(self, membership):
        self.created.append(membership)
        return "mem-new"

    def add_attended_event_and_purchase(self, membership_id, event_id, purchase_id):
        self.attended.append((membership_id, event_id, purchase_id))
        return True


class _DummyParticipantRepo:
    def __init__(self):
        self.created = []

    def create(self, event_id, payload):
        self.created.append((event_id, payload))
        return "part-1"

    def create_for_purchase(self, event_id, participant, checkout_index=0, capacity_reservation_id=None):
        return self.create_from_model(event_id, participant)

    def create_from_model(self, event_id, participant):
        self.created.append((event_id, participant))
        return "part-1"


def _make_service():
    service = EventPaymentService.__new__(EventPaymentService)
    service.paypal_client = None
    service.debug = False
    service.orders_controller = _DummyOrdersController()
    service.event_repository = _DummyEventRepo()
    service.membership_repository = _DummyMembershipRepo()
    service.membership_settings_repository = _DummyMembershipSettingsRepo()
    service.order_repository = _DummyOrderRepo()
    service.capacity_repository = DummyCapacityRepository()
    service.purchase_repository = _DummyPurchaseRepo()
    service.participant_repository = _DummyParticipantRepo()
    # No members-only code exists for these tests by default — stays dormant
    # unless a test explicitly overrides it.
    service.discount_code_service = SimpleNamespace(find_active_members_only_code=lambda event_id: None)
    return service


def test_default_paypal_gateway_is_offline_without_credentials(monkeypatch):
    for key in (
        "PAYPAL_CLIENT_ID",
        "PAYPAL_CLIENT_SECRET",
        "PAYPAL_LIVE_CLIENT_ID",
        "PAYPAL_LIVE_CLIENT_SECRET",
    ):
        monkeypatch.delenv(key, raising=False)

    service = _make_service()
    service.orders_controller = None

    from services.payments.paypal_gateway import FakePayPalGateway
    assert isinstance(service._get_paypal_gateway(), FakePayPalGateway)


def _participant(name="Mario"):
    return CheckoutParticipantDTO(
        name=name,
        surname="Rossi",
        email="mario@example.com",
        phone="+390000000000",
        birthdate="01-01-1990",
    )


def _order_payload(order_id="order-1", status="COMPLETED"):
    return {
        "id": order_id,
        "status": status,
        "payment_source": {
            "paypal": {
                "name": {"given_name": "Mario", "surname": "Rossi"},
                "email_address": "mario@example.com",
            }
        },
        "purchase_units": [
            {
                "payments": {
                    "captures": [
                        {
                            "id": "CAP-1",
                            "status": "COMPLETED",
                            "final_capture": True,
                            "amount": {"value": "10.00", "currency_code": "EUR"},
                            "create_time": "2026-02-13T10:00:00Z",
                            "seller_receivable_breakdown": {
                                "paypal_fee": {"value": "0.5"},
                                "net_amount": {"value": "9.5"},
                            },
                        }
                    ]
                }
            }
        ],
    }


def test_create_order_event_requires_single_cart_item():
    """Il DTO blocca ordini con più cart item prima del service."""
    with pytest.raises(PydanticValidationError):
        PreOrderDTO.model_validate(
            {
                "cart": [
                    {"eventId": "evt-1", "participants": [_participant().to_payload()]},
                    {"eventId": "evt-2", "participants": [_participant().to_payload()]},
                ]
            }
        )


def test_create_order_event_missing_event_or_participants():
    """Il DTO blocca eventId mancante e lista partecipanti vuota."""
    with pytest.raises(PydanticValidationError):
        PreOrderDTO.model_validate({"cart": [{"eventId": "", "participants": []}]})


def test_create_order_event_run_basic_checks_error(monkeypatch):
    """Surfaces validation errors from participant checks."""
    service = _make_service()
    event = Event(title="Test", date="13-02-2026")
    service.event_repository = _DummyEventRepo(model=event)

    def fake_checks(*args, **kwargs):
        return ParticipantCheckResult(errors=["err"])

    monkeypatch.setattr("services.payments.event_payment_service.run_basic_checks", fake_checks)
    payload = PreOrderDTO(cart=[PreOrderCartItemDTO(eventId="evt-1", participants=[_participant()])])
    with pytest.raises(ValidationError) as exc:
        service.create_order_event(payload)
    assert getattr(exc.value, "details", None) == ["err"]


def test_create_order_event_only_members_requires_fee(monkeypatch):
    """Requires membership fee when new memberships must be created."""
    service = _make_service()
    event = Event(title="Test", date="13-02-2026", purchase_mode=EventPurchaseAccessType.ONLY_MEMBERS)
    service.event_repository = _DummyEventRepo(model=event)
    service.membership_settings_repository = _DummyMembershipSettingsRepo(fee=None)

    monkeypatch.setattr(
        "services.payments.event_payment_service.run_basic_checks",
        lambda *args, **kwargs: ParticipantCheckResult(),
    )
    payload = PreOrderDTO(cart=[PreOrderCartItemDTO(eventId="evt-1", participants=[_participant()])])
    with pytest.raises(ValidationError) as exc:
        service.create_order_event(payload)
    assert "membership fee" in str(exc.value)


def test_create_order_event_only_registered_members_rejects_non_members(monkeypatch):
    """Rejects non-member participants for members-only events."""
    service = _make_service()
    event = Event(title="Test", date="13-02-2026", purchase_mode=EventPurchaseAccessType.ONLY_ALREADY_REGISTERED_MEMBERS)
    service.event_repository = _DummyEventRepo(model=event)
    result = ParticipantCheckResult(non_members=["User"])
    monkeypatch.setattr("services.payments.event_payment_service.run_basic_checks", lambda *args, **kwargs: result)
    payload = PreOrderDTO(cart=[PreOrderCartItemDTO(eventId="evt-1", participants=[_participant()])])
    with pytest.raises(ValidationError):
        service.create_order_event(payload)


def test_create_order_event_on_request_rejected(monkeypatch):
    """Rejects orders for on-request events."""
    service = _make_service()
    event = Event(title="Test", date="13-02-2026", purchase_mode=EventPurchaseAccessType.ON_REQUEST)
    service.event_repository = _DummyEventRepo(model=event)
    monkeypatch.setattr(
        "services.payments.event_payment_service.run_basic_checks",
        lambda *args, **kwargs: ParticipantCheckResult(),
    )
    payload = PreOrderDTO(cart=[PreOrderCartItemDTO(eventId="evt-1", participants=[_participant()])])
    with pytest.raises(ValidationError):
        service.create_order_event(payload)


def test_create_order_event_paypal_failure(monkeypatch):
    """Fails when PayPal order creation returns non-success status."""
    service = _make_service()
    event = Event(title="Test", date="13-02-2026")
    service.event_repository = _DummyEventRepo(model=event)
    service.orders_controller = _DummyOrdersController(create_response=SimpleNamespace(status_code=400, body={}))
    monkeypatch.setattr("services.payments.event_payment_service.ApiHelper.json_serialize", lambda body: json.dumps(body))
    monkeypatch.setattr(
        "services.payments.event_payment_service.run_basic_checks",
        lambda *args, **kwargs: ParticipantCheckResult(),
    )
    payload = PreOrderDTO(cart=[PreOrderCartItemDTO(eventId="evt-1", participants=[_participant()])])
    with pytest.raises(ExternalServiceError):
        service.create_order_event(payload)


def test_create_order_event_missing_order_id(monkeypatch):
    """Fails when PayPal response lacks an order id."""
    service = _make_service()
    event = Event(title="Test", date="13-02-2026")
    service.event_repository = _DummyEventRepo(model=event)
    service.orders_controller = _DummyOrdersController(
        create_response=SimpleNamespace(status_code=201, body={"status": "CREATED"})
    )
    monkeypatch.setattr("services.payments.event_payment_service.ApiHelper.json_serialize", lambda body: json.dumps(body))
    monkeypatch.setattr(
        "services.payments.event_payment_service.run_basic_checks",
        lambda *args, **kwargs: ParticipantCheckResult(),
    )
    payload = PreOrderDTO(cart=[PreOrderCartItemDTO(eventId="evt-1", participants=[_participant()])])
    with pytest.raises(ExternalServiceError):
        service.create_order_event(payload)


def test_create_order_event_happy_path(monkeypatch):
    """Creates PayPal order and stores staged order successfully."""
    service = _make_service()
    event = Event(title="Test", date="13-02-2026", price=10, fee=1)
    service.event_repository = _DummyEventRepo(model=event)
    service.orders_controller = _DummyOrdersController(
        create_response=SimpleNamespace(status_code=201, body={"id": "order-1", "status": "CREATED"})
    )
    monkeypatch.setattr("services.payments.event_payment_service.ApiHelper.json_serialize", lambda body: json.dumps(body))
    monkeypatch.setattr(
        "services.payments.event_payment_service.run_basic_checks",
        lambda *args, **kwargs: ParticipantCheckResult(),
    )
    payload = PreOrderDTO(cart=[PreOrderCartItemDTO(eventId="evt-1", participants=[_participant()])])
    result = service.create_order_event(payload)
    assert result.id == "order-1"
    assert service.order_repository.saved


def test_create_order_event_only_members_adds_targets(monkeypatch):
    """Stores membership targets for non-member participants in ONLY_MEMBERS events."""
    service = _make_service()
    event = Event(
        title="Test",
        date="13-02-2026",
        price=10,
        fee=1,
        purchase_mode=EventPurchaseAccessType.ONLY_MEMBERS,
    )
    service.event_repository = _DummyEventRepo(model=event)
    service.membership_settings_repository = _DummyMembershipSettingsRepo(fee=20.0)
    service.orders_controller = _DummyOrdersController(
        create_response=SimpleNamespace(status_code=201, body={"id": "order-2", "status": "CREATED"})
    )

    monkeypatch.setattr("services.payments.event_payment_service.ApiHelper.json_serialize", lambda body: json.dumps(body))

    member = Membership(id="mem-1", email="mario@example.com")
    result = ParticipantCheckResult(membership_docs={"mario@example.com": member})
    monkeypatch.setattr("services.payments.event_payment_service.run_basic_checks", lambda *args, **kwargs: result)

    p1 = _participant(name="Mario")
    p2 = CheckoutParticipantDTO(
        name="Luigi",
        surname="Verdi",
        email="luigi@example.com",
        phone="+390000000001",
        birthdate="01-01-1990",
    )
    payload = PreOrderDTO(cart=[PreOrderCartItemDTO(eventId="evt-1", participants=[p1, p2])])

    response = service.create_order_event(payload)
    assert response.id == "order-2"
    saved_order = service.order_repository.saved[0][1]
    assert len(saved_order.membership_targets) == 1
    assert saved_order.membership_fee == 20.0
    assert "mario@example.com" in saved_order.membership_lookup


def test_create_order_event_only_registered_members_success(monkeypatch):
    """Allows ONLY_ALREADY_REGISTERED_MEMBERS when all participants are valid members."""
    service = _make_service()
    event = Event(
        title="Test",
        date="13-02-2026",
        purchase_mode=EventPurchaseAccessType.ONLY_ALREADY_REGISTERED_MEMBERS,
    )
    service.event_repository = _DummyEventRepo(model=event)
    service.orders_controller = _DummyOrdersController(
        create_response=SimpleNamespace(status_code=201, body={"id": "order-3", "status": "CREATED"})
    )

    monkeypatch.setattr("services.payments.event_payment_service.ApiHelper.json_serialize", lambda body: json.dumps(body))
    result = ParticipantCheckResult(
        members=["Mario"],
        non_members=[],
        membership_docs={"mario@example.com": Membership(id="mem-1", email="mario@example.com")},
    )
    monkeypatch.setattr("services.payments.event_payment_service.run_basic_checks", lambda *args, **kwargs: result)

    payload = PreOrderDTO(cart=[PreOrderCartItemDTO(eventId="evt-1", participants=[_participant()])])
    response = service.create_order_event(payload)
    assert response.id == "order-3"
    saved_order = service.order_repository.saved[0][1]
    assert saved_order.membership_lookup.get("mario@example.com")


def test_capture_order_event_missing_order_id():
    """Il DTO blocca capture senza order_id prima del service."""
    with pytest.raises(PydanticValidationError):
        OrderCaptureDTO.model_validate({"order_id": ""})


def test_capture_order_event_updates_status_on_validation_error(monkeypatch):
    """Updates order status if capture validation fails."""
    service = _make_service()
    future_date = (datetime.datetime.now() + datetime.timedelta(days=1)).strftime("%d-%m-%Y")
    service.event_repository = _DummyEventRepo(
        model=Event(title="Test", date=future_date, start_time="20:00", end_time="23:00")
    )
    service.order_repository = _DummyOrderRepo(
        order_data=EventOrder(
            order_id="order-1",
            event_id="evt-1",
            total=10.0,
            participants=[_participant().to_payload()],
        ).to_firestore(include_none=True)
    )
    monkeypatch.setattr(service, "capture_paypal_order", lambda order_id: _order_payload(status="FAILED"))

    with pytest.raises(ValidationError):
        service.capture_order_event(OrderCaptureDTO(order_id="order-1"))

    assert service.order_repository.status_updates


def test_capture_amount_mismatch_records_capture_before_raising(monkeypatch):
    """A completed provider capture must be persisted before local amount validation."""
    service = _make_service()
    future_date = (datetime.datetime.now() + datetime.timedelta(days=1)).strftime("%d-%m-%Y")
    service.event_repository = _DummyEventRepo(
        model=Event(title="Test", date=future_date, start_time="20:00", end_time="23:00")
    )
    service.order_repository = _DummyOrderRepo(
        order_data=EventOrder(
            order_id="order-1",
            event_id="evt-1",
            total=99.0,
            participants=[_participant().to_payload()],
        )
    )
    monkeypatch.setattr(service, "capture_paypal_order", lambda order_id: _order_payload())

    with pytest.raises(ValidationError, match="does not match expected amount"):
        service.capture_order_event(OrderCaptureDTO(order_id="order-1"))

    assert service.order_repository.captured_updates == [("order-1", "paypal")]


def test_capture_loser_conflict_leaves_no_side_effects(monkeypatch):
    """A lost capture claim must not use the discount, create a purchase or complete the order."""
    service = _make_service()
    future_date = (datetime.datetime.now() + datetime.timedelta(days=1)).strftime("%d-%m-%Y")
    service.event_repository = _DummyEventRepo(
        model=Event(title="Test", date=future_date, start_time="20:00", end_time="23:00")
    )
    orders = _DummyOrderRepo(order_data=EventOrder(
        order_id="order-1", event_id="evt-1", total=10.0, discount_code_id="disc-1",
        participants=[_participant().to_payload()],
    ))
    conflict = ConflictError("Order capture already claimed")

    def lost_claim(order_id, payment_method):
        raise conflict

    orders.mark_captured = lost_claim
    service.order_repository = orders

    def forbidden(*_args, **_kwargs):
        pytest.fail("Side effect after a lost capture claim")

    service.discount_code_repository = SimpleNamespace(reserve_usage=lambda *args: "token", begin_capture=lambda *args: None,
                                                       consume_reservation=forbidden)
    service.purchase_repository = SimpleNamespace(create=forbidden, create_from_model=forbidden, create_for_order=forbidden,
                                                  update_participants=forbidden)
    monkeypatch.setattr(service, "save_purchase", forbidden)
    monkeypatch.setattr(service, "capture_paypal_order", lambda order_id: _order_payload())

    with pytest.raises(ConflictError) as raised:
        service.capture_order_event(OrderCaptureDTO(order_id="order-1"))

    assert raised.value is conflict
    assert orders.purchase_updates == [] and orders.status_updates == []


def test_capture_paypal_order_uses_stable_idempotency_key(monkeypatch):
    """Retries for one order must reuse the same PayPal-Request-Id."""
    response = SimpleNamespace(status_code=200, body=_order_payload())
    service = _make_service()
    controller = _DummyOrdersController(capture_response=response)
    service.orders_controller = controller
    monkeypatch.setattr(
        "services.payments.event_payment_service.ApiHelper.json_serialize",
        lambda body: json.dumps(body),
    )

    service.capture_paypal_order("order-1")
    service.capture_paypal_order("order-1")
    service.capture_paypal_order("order-2")

    assert [request["paypal_request_id"] for request in controller.capture_requests] == [
        "mcp-capture-order-1",
        "mcp-capture-order-1",
        "mcp-capture-order-2",
    ]


def test_capture_order_event_order_not_found(monkeypatch):
    """Raises when the staged order cannot be found."""
    service = _make_service()
    service.order_repository = _DummyOrderRepo(order_data=None)
    monkeypatch.setattr(service, "capture_paypal_order", lambda order_id: _order_payload())
    with pytest.raises(NotFoundError):
        service.capture_order_event(OrderCaptureDTO(order_id="order-1"))


def test_capture_order_event_rejects_inactive_event_before_paypal(monkeypatch):
    """An expired event must be rejected before the irreversible PayPal capture."""
    service = _make_service()
    service.event_repository = _DummyEventRepo(
        model=Event(title="Expired", date="01-01-2020", start_time="20:00", end_time="23:00")
    )
    service.order_repository = _DummyOrderRepo(
        order_data=EventOrder(order_id="order-1", event_id="evt-1", total=10.0)
    )
    capture_calls = []
    monkeypatch.setattr(service, "capture_paypal_order", lambda order_id: capture_calls.append(order_id))

    with pytest.raises(ValidationError):
        service.capture_order_event(OrderCaptureDTO(order_id="order-1"))

    assert capture_calls == []
    assert service.order_repository.captured_updates == []


def test_capture_order_event_completed_retry_is_idempotent(monkeypatch):
    """A completed terminal order returns the existing purchase without PayPal calls."""
    service = _make_service()
    service.order_repository = _DummyOrderRepo(
        order_data=EventOrder(
            order_id="order-1",
            event_id="evt-1",
            captured=True,
            purchase_id="pur-1",
            payment_method="paypal",
            order_status="COMPLETED",
        )
    )
    monkeypatch.setattr(
        service,
        "capture_paypal_order",
        lambda order_id: pytest.fail("PayPal capture must not be called on retry"),
    )

    result = service.capture_order_event(OrderCaptureDTO(order_id="order-1"))

    assert result.purchase_id == "pur-1"
    assert result.payment_method == "paypal"


def test_capture_order_event_partial_capture_fails_without_recapturing(monkeypatch):
    """A partial provisioning state is explicit and never triggers a second capture."""
    service = _make_service()
    service.order_repository = _DummyOrderRepo(
        order_data=EventOrder(
            order_id="order-1",
            event_id="evt-1",
            captured=True,
            purchase_id="pur-1",
            payment_method="paypal",
            order_status="PURCHASE_CREATED",
        )
    )
    monkeypatch.setattr(
        service,
        "capture_paypal_order",
        lambda order_id: pytest.fail("PayPal capture must not be called for partial orders"),
    )

    with pytest.raises(ConflictError) as exc_info:
        service.capture_order_event(OrderCaptureDTO(order_id="order-1"))

    assert exc_info.value.payload["code"] == "ORDER_PROVISIONING_INCOMPLETE"
    assert exc_info.value.payload["purchase_id"] == "pur-1"


def test_capture_order_event_happy_path(monkeypatch):
    """Captures order, creates purchase, handles memberships, and clears staging."""
    service = _make_service()
    future_date = (datetime.datetime.now() + datetime.timedelta(days=1)).strftime("%d-%m-%Y")
    event = Event(title="Test", date=future_date, start_time="23:00", end_time="05:00")
    service.event_repository = _DummyEventRepo(model=event)
    participants = [_participant().to_payload()]
    membership_targets = [_participant(name="Luigi").to_payload()]
    event_order = EventOrder(
        order_id="order-1",
        order_status="CREATED",
        purchase_type=PurchaseTypes.EVENT,
        cart=[{"eventId": "evt-1"}],
        total=10.0,
        reference_id="evt-1",
        event_meta={},
        event_id="evt-1",
        participants=participants,
        event_price=10.0,
        event_fee=1.0,
        membership_targets=membership_targets,
        membership_fee=10.0,
        purchase_mode=EventPurchaseAccessType.PUBLIC,
        membership_lookup={"mario@example.com": {"id": "mem-1", "email": "mario@example.com"}},
    )
    service.order_repository = _DummyOrderRepo(order_data=event_order.to_firestore(include_none=True))
    service.purchase_repository = _DummyPurchaseRepo()
    service.membership_repository = _DummyMembershipRepo()
    service.participant_repository = _DummyParticipantRepo()

    monkeypatch.setattr(service, "capture_paypal_order", lambda order_id: _order_payload())
    monkeypatch.setattr(service, "save_purchase", lambda *args, **kwargs: "pur-1")
    monkeypatch.setattr(
        service,
        "create_memberships_for_targets",
        lambda *args, **kwargs: [MembershipRef(email="new@example.com", membership_id="mem-2")],
    )
    handled = {}
    monkeypatch.setattr(
        service,
        "handle_event_participants",
        lambda *args, **kwargs: handled.update({"called": True}),
    )

    result = service.capture_order_event(OrderCaptureDTO(order_id="order-1"))

    assert result.purchase_id == "pur-1"
    assert handled.get("called") is True
    assert service.purchase_repository.updated
    assert service.order_repository.deleted == []
    assert service.order_repository.status_updates[-1] == ("order-1", "COMPLETED")


def test_exhausted_discount_is_rejected_before_any_capture(monkeypatch):
    service = _make_service()
    future_date = (datetime.datetime.now() + datetime.timedelta(days=1)).strftime('%d-%m-%Y')
    service.event_repository = _DummyEventRepo(
        model=Event(title='Test', date=future_date, start_time='20:00', end_time='23:00'))
    service.order_repository = _DummyOrderRepo(order_data=EventOrder(
        order_id='order-1', event_id='evt-1', total=10, discount_code_id='disc-1'))

    def exhausted(*args):
        raise ConflictError('Discount exhausted')

    def forbidden(*args):
        pytest.fail('Losing checkout was sent to PayPal')

    service.discount_code_repository = SimpleNamespace(reserve_usage=exhausted)
    monkeypatch.setattr(service, 'capture_paypal_order', forbidden)
    with pytest.raises(ConflictError, match='Discount exhausted'):
        service.capture_order_event(OrderCaptureDTO(order_id='order-1'))


@pytest.mark.parametrize('outcome,expected', [
    ('declined', ['reserve', 'begin', 'provider', 'release']),
    ('failed', ['reserve', 'begin', 'provider', 'release']),
    ('transport', ['reserve', 'begin', 'provider']),
    ('malformed', ['reserve', 'begin', 'provider']),
    ('amount_mismatch', ['reserve', 'begin', 'provider']),
    ('paid_local_failure', ['reserve', 'begin', 'provider', 'consume']),
])
def test_discount_reservation_tracks_payment_outcome(monkeypatch, outcome, expected):
    service = _make_service()
    future_date = (datetime.datetime.now() + datetime.timedelta(days=1)).strftime('%d-%m-%Y')
    service.event_repository = _DummyEventRepo(
        model=Event(title='Test', date=future_date, start_time='20:00', end_time='23:00'))
    service.order_repository = _DummyOrderRepo(order_data=EventOrder(
        order_id='order-1', event_id='evt-1', total=10, discount_code_id='disc-1'))
    operations = []

    def reserve(discount_id, order_id):
        assert (discount_id, order_id) == ('disc-1', 'order-1')
        operations.append('reserve')
        return 'attempt-1'

    def transition(name):
        def change(discount_id, order_id, token):
            assert (discount_id, order_id, token) == ('disc-1', 'order-1', 'attempt-1')
            operations.append(name)
        return change

    service.discount_code_repository = SimpleNamespace(
        reserve_usage=reserve, begin_capture=transition('begin'),
        release_reservation=transition('release'), consume_reservation=transition('consume'))

    def provider(order_id):
        operations.append('provider')
        if outcome == 'transport':
            raise ExternalServiceError('Unknown capture outcome')
        payload = _order_payload()
        capture = payload['purchase_units'][0]['payments']['captures'][0]
        if outcome in ('declined', 'failed'):
            capture['status'] = outcome.upper()
        elif outcome == 'malformed':
            capture.pop('id')
        elif outcome == 'amount_mismatch':
            capture['amount']['value'] = '99.00'
        return payload

    def provisioning_failure(*args, **kwargs):
        raise RuntimeError('Failure after payment')

    monkeypatch.setattr(service, 'capture_paypal_order', provider)
    monkeypatch.setattr(service, 'save_purchase', provisioning_failure)
    error = (ExternalServiceError if outcome == 'transport' else
             RuntimeError if outcome == 'paid_local_failure' else ValidationError)
    with pytest.raises(error):
        service.capture_order_event(OrderCaptureDTO(order_id='order-1'))
    assert operations == expected
    assert service.purchase_repository.created == []


@pytest.mark.parametrize('problem', ['unreadable_amount', 'missing_total', 'absent_total',
    'nan_amount', 'infinite_amount', 'negative_amount', 'unreadable_total', 'nan_total',
    'infinite_total', 'negative_total', 'amount_container_string', 'amount_container_list',
    'extreme_amount', 'over_tolerance_precision', 'not_final', 'missing_final', 'string_final', 'numeric_final'])
def test_unverifiable_capture_records_payment_but_never_provisions(monkeypatch, problem):
    service = _make_service()
    future = (datetime.datetime.now() + datetime.timedelta(days=1)).strftime('%d-%m-%Y')
    service.event_repository = _DummyEventRepo(model=Event(title='Event', date=future, start_time='20:00', end_time='23:00'))
    order = EventOrder(order_id='order-1', event_id='evt-1', total=10,
                       participants=[_participant().to_payload()])
    body = _order_payload()
    capture = body['purchase_units'][0]['payments']['captures'][0]
    if problem.startswith('amount_container_'):
        capture['amount'] = 'invalid' if problem.endswith('string') else ['10.00']
    elif problem == 'extreme_amount':
        capture['amount']['value'] = '1E+1000000'
    elif problem == 'over_tolerance_precision':
        capture['amount']['value'] = '10.010000000000000000000000000001'
    elif problem == 'absent_total':
        raw = order.to_firestore()
        raw.pop('total')
        order = EventOrder.from_firestore(raw, 'order-1')
        capture['amount']['value'] = '0.00'
    elif problem == 'missing_total':
        order.total = None
    elif problem.endswith('_total'):
        order.total = {'unreadable_total': 'invalid', 'nan_total': float('nan'),
                       'infinite_total': float('inf'), 'negative_total': -10}[problem]
    elif problem.endswith('_amount'):
        capture['amount']['value'] = {'unreadable_amount': 'invalid', 'nan_amount': 'NaN',
                                    'infinite_amount': 'Infinity', 'negative_amount': '-10.00'}[problem]
    elif problem == 'missing_final':
        capture.pop('final_capture')
    else:
        capture['final_capture'] = {'not_final': False, 'string_final': 'false', 'numeric_final': 1}[problem]
    service.order_repository = _DummyOrderRepo(order_data=order)
    calls = []
    def provider(order_id):
        calls.append(order_id)
        return body
    monkeypatch.setattr(service, 'capture_paypal_order', provider)
    with pytest.raises(ValidationError):
        service.capture_order_event(OrderCaptureDTO(order_id='order-1'))
    assert calls == ['order-1']
    assert service.order_repository.captured_updates == [('order-1', 'paypal')]
    assert service.purchase_repository.created == []
    assert service.participant_repository.created == []


@pytest.mark.parametrize('amount', ['10.01', '9.99', '10.009999999999999999999999999999',
                                  '9.990000000000000000000000000001', '10.000000000000000000000000000001'])
def test_decimal_tolerance_keeps_values_within_one_cent(amount):
    from models import PayPalOrderInfo
    body = _order_payload()
    body['purchase_units'][0]['payments']['captures'][0]['amount']['value'] = amount
    _make_service()._validate_capture_amount(PayPalOrderInfo.from_payload(body), EventOrder(total=10))


def test_cleanup_winner_prevents_provider_capture(monkeypatch):
    service = _make_service()
    future = (datetime.datetime.now() + datetime.timedelta(days=1)).strftime('%d-%m-%Y')
    service.event_repository = _DummyEventRepo(model=Event(title='Event', date=future, start_time='20:00', end_time='23:00'))
    service.order_repository = _DummyOrderRepo(order_data=EventOrder(order_id='order-1', event_id='evt-1', total=10))
    def deleted(*args):
        raise NotFoundError('Order removed by cleanup')
    service.capacity_repository.begin_capture = deleted
    monkeypatch.setattr(service, 'capture_paypal_order', lambda _: pytest.fail('Provider called after cleanup removed order'))
    with pytest.raises(NotFoundError):
        service.capture_order_event(OrderCaptureDTO(order_id='order-1'))


def _buyer_with_phone_of_another_card():
    """A buyer with a new email whose phone already belongs to a card registered with another email."""
    buyer = CheckoutParticipantDTO(
        name="Luigi",
        surname="Verdi",
        email="nuova@example.com",
        phone="+390000000001",
        birthdate="01-01-1990",
    )
    card = Membership(id="mem-9", name="Luigi", surname="Verdi", email="vecchia@example.com", phone="+390000000001")
    return buyer, {"+390000000001": card}


def test_create_order_event_rejects_phone_of_another_card_before_any_payment(monkeypatch):
    """The phone belongs to a card with another email: stop before PayPal, the seat hold and the stored order."""
    service = _make_service()
    event = Event(title="Test", date="13-02-2026", price=10, fee=1, purchase_mode=EventPurchaseAccessType.ONLY_MEMBERS)
    service.event_repository = _DummyEventRepo(model=event)
    service.membership_settings_repository = _DummyMembershipSettingsRepo(fee=20.0)
    buyer, service.membership_repository.models_by_phone = _buyer_with_phone_of_another_card()
    monkeypatch.setattr("services.payments.event_payment_service.run_basic_checks",
                        lambda *args, **kwargs: ParticipantCheckResult())
    reserved = []
    service.capacity_repository.reserve = lambda *args, **kwargs: reserved.append(args) or "token"
    monkeypatch.setattr(service, "_get_paypal_gateway", lambda: pytest.fail("PayPal must not be called"))

    with pytest.raises(ValidationError) as caught:
        service.create_order_event(PreOrderDTO(cart=[PreOrderCartItemDTO(eventId="evt-1", participants=[buyer])]))

    assert caught.value.details == [CONTACT_PROBLEM]
    assert not any("telefono" in line.lower() for line in caught.value.details), "Must not confirm the phone is registered"
    assert "vecchia@example.com" not in str(caught.value.details), "The other member's email must not be disclosed"
    assert reserved == []
    assert service.order_repository.saved == []


def test_capture_order_event_rejects_phone_of_another_card_before_paypal(monkeypatch):
    """An order stored before the card appeared must still be stopped before the irreversible capture."""
    service = _make_service()
    future_date = (datetime.datetime.now() + datetime.timedelta(days=1)).strftime("%d-%m-%Y")
    service.event_repository = _DummyEventRepo(model=Event(title="Test", date=future_date, start_time="23:00", end_time="05:00"))
    buyer, service.membership_repository.models_by_phone = _buyer_with_phone_of_another_card()
    order = EventOrder(
        order_id="order-1", order_status="CREATED", purchase_type=PurchaseTypes.EVENT, cart=[{"eventId": "evt-1"}],
        total=11.0, reference_id="evt-1", event_meta={}, event_id="evt-1", participants=[buyer.to_payload()],
        event_price=10.0, event_fee=1.0, membership_targets=[buyer.to_payload()], membership_fee=10.0,
        purchase_mode=EventPurchaseAccessType.ONLY_MEMBERS, capacity_reservation_id="token",
    )
    service.order_repository = _DummyOrderRepo(order_data=order.to_firestore(include_none=True))
    capture_calls = []
    monkeypatch.setattr(service, "capture_paypal_order", lambda order_id: capture_calls.append(order_id))

    with pytest.raises(ValidationError) as caught:
        service.capture_order_event(OrderCaptureDTO(order_id="order-1"))

    assert caught.value.details == [CONTACT_PROBLEM]
    assert not any("telefono" in line.lower() for line in caught.value.details), "Must not confirm the phone is registered"
    assert capture_calls == []
    assert service.order_repository.captured_updates == []


@pytest.mark.parametrize("own_card, other_card_phone, blocked", [
    # Renewal: the card keeps its own phone, so a phone typed in the form never reaches another card.
    (Membership(id="mem-1", email="mario@example.com", phone="+390000000000"), "+390000000000", False),
    (Membership(id="mem-1", email="mario@example.com", phone="+390000000009"), "+390000000000", False),
    # Renewal of a card without phone: the buyer's phone would be copied onto it, so another holder blocks it.
    (Membership(id="mem-1", email="mario@example.com", phone=""), "+390000000000", True),
    # New card: any holder of the phone blocks, whatever the case of the stored email.
    (None, "+390000000000", True),
])
def test_member_contact_check_only_blocks_cards_that_would_take_the_phone(own_card, other_card_phone, blocked):
    service = _make_service()
    if own_card:
        service.membership_repository.models_by_email = {"mario@example.com": own_card}
    holder = Membership(id="mem-9", email="Altra@Example.COM", phone=other_card_phone)
    service.membership_repository.models_by_phone = {other_card_phone: holder}
    if own_card and own_card.phone == other_card_phone:
        service.membership_repository.models_by_phone = {other_card_phone: own_card}

    if blocked:
        with pytest.raises(ValidationError):
            service._assert_member_contacts_free([_participant()])
    else:
        service._assert_member_contacts_free([_participant()])


def test_member_contact_check_ignores_a_free_or_missing_phone():
    service = _make_service()
    buyer = _participant()
    service._assert_member_contacts_free([buyer])  # nobody holds the phone
    service._assert_member_contacts_free([CheckoutParticipantDTO.model_construct(
        name="A", surname="B", email="a@example.com", phone="", birthdate="01-01-1990")])
