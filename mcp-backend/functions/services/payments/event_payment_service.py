import json
import logging
import os
from datetime import datetime, timezone
from decimal import Decimal, DecimalException, InvalidOperation, localcontext, ROUND_UP
from typing import Any, Dict, List, Optional, Tuple

from google.cloud import firestore
from paypalserversdk.api_helper import ApiHelper
from paypalserversdk.controllers.orders_controller import OrdersController
from paypalserversdk.exceptions.api_exception import ApiException
from paypalserversdk.models.amount_with_breakdown import AmountWithBreakdown
from paypalserversdk.models.checkout_payment_intent import CheckoutPaymentIntent
from paypalserversdk.models.order_request import OrderRequest
from paypalserversdk.models.purchase_unit_request import PurchaseUnitRequest
from paypalserversdk.paypal_serversdk_client import PaypalServersdkClient

from domain.membership_rules import (
    build_renewal_record, is_membership_active, membership_matches_year, membership_years_from_renewals,
)
from domain.participant_rules import assert_member_contacts_free, run_basic_checks
from domain.registration_rules import checkout_keys
from dto.preorder import (
    CheckoutParticipantDTO,
    EventOrderCreateResponseDTO,
    OrderCaptureDTO,
    OrderCaptureResponseDTO,
    PreOrderDTO,
)
from errors.service_errors import ConflictError, ExternalServiceError, NotFoundError, ValidationError
from interfaces.repositories import (
    EventRepositoryProtocol,
    MembershipRepositoryProtocol,
    MembershipSettingsRepositoryProtocol,
    OrderRepositoryProtocol,
    ParticipantRepositoryProtocol,
    PurchaseRepositoryProtocol,
)
from interfaces.services import MembershipsServiceProtocol
from mappers.payment_mappers import create_event_order_model
from mappers.purchase_mappers import order_capture_to_response, paypal_order_create_to_response
from models import (
    Event,
    EventOrder,
    EventParticipant,
    EventPurchase,
    EventPurchaseAccessType,
    Membership,
    MembershipRef,
    PaymentMethod,
    PayPalOrderCreateResponse,
    PayPalOrderInfo,
    PurchaseTypes,
)
from repositories.event_repository import EventRepository
from repositories.discount_code_repository import DiscountCodeRepository
from repositories.membership_repository import MembershipRepository
from repositories.membership_settings_repository import MembershipSettingsRepository
from repositories.order_repository import OrderRepository
from repositories.participant_repository import ParticipantRepository
from repositories.event_capacity_repository import EventCapacityRepository
from repositories.purchase_repository import PurchaseRepository
from services.core.error_logs_service import log_external_error
from services.memberships.renewal_command import RenewMembershipCommand
from services.payments.discount_code_service import DiscountCodeService
from services.payments.paypal_gateway import PayPalGateway, SdkPayPalGateway, build_paypal_gateway
from utils.events_utils import calculate_end_of_year, ensure_event_is_active, normalize_email, normalize_phone
from utils.safe_logging import redact_sensitive, safe_id


logger = logging.getLogger("EventPaymentService")


class EventPaymentService:
    _instance = None

    @classmethod
    def instance(cls):
        if cls._instance is None:
            cls._instance = cls()
        return cls._instance

    def __init__(
        self,
        event_repository: Optional[EventRepositoryProtocol] = None,
        membership_repository: Optional[MembershipRepositoryProtocol] = None,
        membership_settings_repository: Optional[MembershipSettingsRepositoryProtocol] = None,
        order_repository: Optional[OrderRepositoryProtocol] = None,
        purchase_repository: Optional[PurchaseRepositoryProtocol] = None,
        participant_repository: Optional[ParticipantRepositoryProtocol] = None,
        memberships_service: Optional[MembershipsServiceProtocol] = None,
        paypal_client: Optional[PaypalServersdkClient] = None,
        discount_code_repository: Optional[DiscountCodeRepository] = None,
        discount_code_service: Optional[DiscountCodeService] = None,
        paypal_gateway: Optional[PayPalGateway] = None,
        capacity_repository: Optional[EventCapacityRepository] = None,
    ):
        self.capacity_repository = capacity_repository or EventCapacityRepository()
        self.paypal_client = paypal_client
        self.paypal_gateway = paypal_gateway
        self.orders_controller: Optional[OrdersController] = paypal_client.orders if paypal_client else None
        self.debug = os.getenv("EVENT_PAYMENT_DEBUG", "true").lower() in {"1", "true", "yes"}
        self.event_repository = event_repository or EventRepository()
        self.membership_repository = membership_repository or MembershipRepository()
        self.membership_settings_repository = membership_settings_repository or MembershipSettingsRepository()
        self.order_repository = order_repository or OrderRepository()
        self.purchase_repository = purchase_repository or PurchaseRepository()
        self.participant_repository = participant_repository or ParticipantRepository()
        self.discount_code_repository = discount_code_repository or DiscountCodeRepository()
        self.discount_code_service = discount_code_service or DiscountCodeService(
            discount_code_repository=self.discount_code_repository,
            membership_repository=self.membership_repository,
        )
        if memberships_service is None:
            from services.memberships.memberships_service import MembershipsService

            memberships_service = MembershipsService(
                membership_repository=self.membership_repository,
                settings_repository=self.membership_settings_repository,
                purchase_repository=self.purchase_repository,
                participant_repository=self.participant_repository,
                event_repository=self.event_repository,
            )
        self.memberships_service = memberships_service

    def _get_paypal_gateway(self) -> PayPalGateway:
        gateway = getattr(self, "paypal_gateway", None)
        if gateway is None:
            controller = getattr(self, "orders_controller", None)
            # Temporary compatibility seam for existing explicitly injected SDK
            # doubles. Normal construction always uses validated runtime policy.
            gateway = SdkPayPalGateway(orders_controller=controller) if controller is not None else build_paypal_gateway()
            self.paypal_gateway = gateway
        return gateway

    def _get_membership_fee(self, year: Optional[int] = None) -> Optional[float]:
        target_year = str(year or datetime.now(timezone.utc).year)
        return self.membership_settings_repository.get_price_by_year(target_year)

    def _debug(self, message: str, *args):
        if self.debug:
            try:
                logger.debug("[EventPaymentService] %s", redact_sensitive(message % args if args else message))
            except Exception:
                logger.debug("[EventPaymentService] %s", redact_sensitive({"message": message, "args": args}))

    def _resolve_event_model(self, event_id: str, event_data: Optional[Event]) -> Event:
        if event_data:
            return event_data
        event_model = self.event_repository.get_model(event_id)
        if not event_model:
            raise NotFoundError("Evento non trovato")
        return event_model

    def _registration_memberships(self, participants, membership_lookup=None):
        # Include expired memberships so renewal checkouts share the same identity fence.
        identities = {}
        for person in participants:
            email = normalize_email(person.email)
            member = (membership_lookup or {}).get(email)
            if member is None:
                member = self.membership_repository.find_by_email(email)
            if member is not None:
                identities[email] = member
        return identities

    def _registration_keys(self, participants, membership_lookup=None):
        identities = {email: {**member.to_firestore(), 'id': member.id} for email, member in
                      self._registration_memberships(participants, membership_lookup).items()}
        return checkout_keys([person.model_dump() for person in participants], identities)

    def _membership_lookup_to_models(self, lookup: Dict[str, Any]) -> Dict[str, Membership]:
        membership_models: Dict[str, Membership] = {}
        for email, payload in (lookup or {}).items():
            if not isinstance(payload, dict):
                continue
            data = dict(payload)
            membership_id = data.pop("id", None)
            membership = Membership.from_firestore(data, membership_id)
            membership_models[normalize_email(email)] = membership
        return membership_models

    def _membership_lookup_to_payloads(self, lookup: Dict[str, Membership]) -> Dict[str, Dict[str, Any]]:
        payloads: Dict[str, Dict[str, Any]] = {}
        for email, membership in (lookup or {}).items():
            payload = membership.to_firestore(include_none=True)
            if membership.id:
                payload["id"] = membership.id
            payloads[normalize_email(email)] = payload
        return payloads

    def _get_memberships_service(self) -> MembershipsServiceProtocol:
        memberships_service = getattr(self, "memberships_service", None)
        if memberships_service is None:
            from services.memberships.memberships_service import MembershipsService

            memberships_service = MembershipsService(
                membership_repository=self.membership_repository,
                settings_repository=self.membership_settings_repository,
                purchase_repository=self.purchase_repository,
                participant_repository=self.participant_repository,
                event_repository=self.event_repository,
            )
            self.memberships_service = memberships_service
        return memberships_service

    def create_order_event(
        self,
        payload: PreOrderDTO,
        event_data: Optional[Event] = None,
    ) -> EventOrderCreateResponseDTO:
        cart_item = payload.cart[0]
        event_id = cart_item.event_id
        participants = cart_item.participants or []
        membership_fee = None

        event_model = self._resolve_event_model(event_id, event_data)
        purchase_mode = event_model.purchase_mode or EventPurchaseAccessType.PUBLIC
        self._debug(
            "Processing order creation for event %s with %d participants",
            event_id,
            len(participants),
        )

        normalized_participants = self._normalize_participants(participants)
        validation_result = run_basic_checks(
            event_id,
            normalized_participants,
            event_model,
            participant_repository=self.participant_repository,
            membership_repository=self.membership_repository,
        )
        if validation_result.errors:
            err = ValidationError("validation_error")
            err.details = validation_result.errors
            raise err

        membership_targets, membership_lookup = self._determine_membership_targets(
            purchase_mode,
            normalized_participants,
            validation_result,
        )
        membership_lookup_payload = self._membership_lookup_to_payloads(membership_lookup)
        self._assert_member_contacts_free(membership_targets)

        if membership_targets:
            membership_fee = self._get_membership_fee()
            if membership_fee is None:
                logger.error("Checkout blocked: missing membership fee for the current year")
                raise ValidationError("Missing membership fee in settings")

        # Auto-detect: if the customer didn't type a code and this is a single-
        # participant order, see whether an active members-only code exists for
        # this event and whether the sole participant is a currently active
        # member. If so, resolve to that code's own (never customer-facing)
        # string so the existing manual-code validation/override/reservation
        # path below runs completely unchanged — this block only selects which
        # code (if any) feeds that path, it never reimplements it.
        effective_discount_code = cart_item.discount_code
        auto_detected_discount_code: Optional[str] = None
        if not effective_discount_code and len(normalized_participants) == 1:
            try:
                members_only_code = self.discount_code_service.find_active_members_only_code(event_id)
            except Exception:
                # Fail open (M-1): a broken/transient lookup must never block an
                # ordinary checkout that typed no code at all — treat it as if
                # no members-only code had been found.
                logger.warning(
                    "Members-only discount lookup failed for event %s; continuing without auto-applied discount",
                    event_id,
                )
                members_only_code = None
            if members_only_code:
                sole_participant = normalized_participants[0]
                sole_participant_email = normalize_email(sole_participant.email)
                sole_participant_membership = membership_lookup.get(sole_participant_email)
                if (
                    sole_participant_membership
                    and is_membership_active(sole_participant_membership)
                    and sole_participant_membership.birthdate == sole_participant.birthdate
                ):
                    effective_discount_code = members_only_code.code
                    auto_detected_discount_code = members_only_code.code

        discount_validation = None
        if effective_discount_code:
            payer_email = normalized_participants[0].email if normalized_participants else ""
            payer_membership_id = None
            membership = membership_lookup.get(normalize_email(payer_email))
            if (
                membership
                and normalized_participants
                and membership.birthdate != normalized_participants[0].birthdate
            ):
                # Owner-confirmed requirement (2026-12-10): membership identity
                # for discount eligibility is email + name + surname + birthdate.
                # A stored birthdate that doesn't match the participant's own
                # means this is not confirmed to be the same person — don't
                # treat them as the member for discount purposes. Scoped to this
                # choke point only: membership_targets/membership_fee above are
                # unaffected.
                membership = None
            if membership and membership.id:
                payer_membership_id = membership.id
            discount_validation = self.discount_code_service.validate_discount_code(
                event_id=event_id,
                code=effective_discount_code,
                participants_count=len(normalized_participants),
                payer_email=payer_email,
                payer_membership_id=payer_membership_id,
                payer_membership=membership,
                event_price=float(event_model.price or 0),
            )
            if not discount_validation.valid:
                if not auto_detected_discount_code:
                    raise ValidationError(discount_validation.error_message or "Codice sconto non valido")
                # Fail open (I-1): a code the customer never typed must never
                # block checkout. Fall back to full price exactly as if no
                # members-only code had ever been found.
                logger.warning(
                    "Auto-applied members-only discount %s failed validation for event %s (%s); "
                    "falling back to full price",
                    safe_id(auto_detected_discount_code),
                    event_id,
                    discount_validation.error_message,
                )
                discount_validation = None

        total = self._compute_total(
            event_model,
            normalized_participants,
            membership_targets,
            membership_fee,
        )
        if discount_validation and discount_validation.valid:
            total = round(float(discount_validation.final_price or 0) + float(event_model.fee or 0), 2)
        formatted_total = f"{total:.2f}"

        order_request = OrderRequest(
            intent=CheckoutPaymentIntent.CAPTURE,
            purchase_units=[
                PurchaseUnitRequest(
                    reference_id=event_id,
                    amount=AmountWithBreakdown(currency_code="EUR", value=formatted_total),
                )
            ],
        )
        registration_memberships = self._registration_memberships(normalized_participants, membership_lookup)
        capacity_token = self.capacity_repository.reserve(event_id, len(normalized_participants),
            self._registration_keys(normalized_participants, registration_memberships),
            membership_lookup=registration_memberships)
        try:
            try:
                order = self._get_paypal_gateway().create_order(order_request)
            except ApiException as exc:
                status = getattr(exc, "response_code", None)
                log_external_error(
                    service="PayPal",
                    operation="create_order_event",
                    source="services.payments.event_payment_service.create_order_event",
                    message=f"Failed to create PayPal order (status: {status})",
                    status_code=status,
                    payload=str(exc),
                    context={"event_id": event_id},
                )
                raise ExternalServiceError(
                    f"Failed to create PayPal order (status: {status})"
                ) from exc
            if order.status_code not in (200, 201):
                log_external_error(
                    service="PayPal",
                    operation="create_order_event",
                    source="services.payments.event_payment_service.create_order_event",
                    message="Failed to create PayPal order",
                    status_code=order.status_code,
                    payload=str(order.payload),
                    context={"event_id": event_id},
                )
                raise ExternalServiceError("Failed to create PayPal order")

            body = order.payload
            order_info = PayPalOrderCreateResponse.from_payload(body)
            if not order_info.order_id:
                raise ExternalServiceError("Missing PayPal order id")
            self._debug(
                "PayPal order created: %s (status %s)",
                order_info.order_id,
                order_info.status,
            )

            event_order = create_event_order_model(
                capacity_reservation_id=capacity_token,
                order_id=order_info.order_id,
                order_status=order_info.status or "CREATED",
                cart_item=cart_item,
                total=total,
                event=event_model,
                participants=normalized_participants,
                membership_targets=membership_targets,
                membership_fee=float(membership_fee) if membership_fee is not None else None,
                purchase_mode=purchase_mode,
                membership_lookup=membership_lookup_payload,
                discount_code_id=discount_validation.discount_code_id if discount_validation else None,
                discount_code=discount_validation.code if discount_validation else None,
                discount_amount=discount_validation.discount_amount if discount_validation else None,
                original_price=float(event_model.price or 0) if discount_validation else None,
            )

            self.order_repository.save(order_info.order_id, event_order)
            self.capacity_repository.bind(event_id, capacity_token, order_info.order_id)
            self._debug("Order document stored for %s", order_info.order_id)
            return paypal_order_create_to_response(order_info)
        except Exception:
            try:
                self.capacity_repository.release(event_id, capacity_token)
            except Exception:
                logger.exception("Unable to release checkout capacity after order creation failure")
            raise

    def _assert_member_contacts_free(self, targets) -> None:
        assert_member_contacts_free(targets, self.membership_repository)

    def _validate_memberships_before_capture(self, order: EventOrder) -> None:
        self._assert_member_contacts_free(self._participants_from_payload(order.membership_targets or []))
        if order.purchase_mode not in (
                EventPurchaseAccessType.ONLY_MEMBERS, EventPurchaseAccessType.ONLY_ALREADY_REGISTERED_MEMBERS):
            return
        current_year = datetime.now(timezone.utc).year
        target_emails = {person.email for person in self._participants_from_payload(order.membership_targets or [])}
        for person in self._participants_from_payload(order.participants or []):
            current = self.membership_repository.find_by_email(person.email)
            if person.email in target_emails:
                if current and membership_matches_year(current, current_year):
                    raise ValidationError("Tesseramento cambiato: nuovo checkout o gestione amministratore richiesta")
            else:
                expected = (order.membership_lookup or {}).get(person.email)
                if (not current or not is_membership_active(current, current_year)
                        or not isinstance(expected, dict) or expected.get("id") != current.id):
                    raise ValidationError("Tessera non valida o cambiata: contatta l'amministratore")

    def capture_order_event(self, payload: OrderCaptureDTO) -> OrderCaptureResponseDTO:
        order_id = payload.order_id

        stored_order = self.order_repository.get_model(order_id)
        if not stored_order:
            raise NotFoundError("Order not found")

        if (
            stored_order.captured
            and stored_order.purchase_id
            and stored_order.order_status == "COMPLETED"
        ):
            self._debug(
                "Order %s already processed, returning existing purchase %s",
                order_id,
                stored_order.purchase_id,
            )
            return order_capture_to_response(
                purchase_id=stored_order.purchase_id,
                payment_method=stored_order.payment_method or "unknown",
            )

        if stored_order.captured:
            error = ConflictError(
                "Payment already captured, but order provisioning is incomplete"
            )
            error.payload = {
                "code": "ORDER_PROVISIONING_INCOMPLETE",
                "order_id": order_id,
                "purchase_id": stored_order.purchase_id,
            }
            raise error

        event_id = stored_order.event_id
        if not event_id:
            raise ValidationError("Missing event_id in stored order")

        # La validità dell'evento deve essere verificata prima della chiamata
        # irreversibile a PayPal.
        try:
            ensure_event_is_active(self._resolve_event_model(event_id, None))
        except ValueError as exc:
            raise ValidationError(str(exc)) from exc

        self._validate_memberships_before_capture(stored_order)
        self.capacity_repository.begin_capture(event_id, stored_order.capacity_reservation_id, order_id,
            self._registration_keys(self._participants_from_payload(stored_order.participants or [])))
        reservation_token = None
        try:
            if stored_order.discount_code_id:
                reservation_token = self.discount_code_repository.reserve_usage(
                    stored_order.discount_code_id, order_id)
                self.discount_code_repository.begin_capture(
                    stored_order.discount_code_id, order_id, reservation_token)
        except Exception:
            # No payment provider was called: a rejected coupon must not trap seats.
            self.capacity_repository.release(event_id, stored_order.capacity_reservation_id, order_id)
            raise

        # Transport errors and malformed responses have an unknown payment outcome:
        # retain the reservation rather than making the last slot available again.
        try:
            order_data = self.capture_paypal_order(order_id)
        except ExternalServiceError as exc:
            # A definitive refusal (e.g. declined card) with the order still uncaptured at PayPal
            # frees the seats at once; anything uncertain keeps them, as before.
            if getattr(exc, "provider_status", None) in (400, 422) and self._paypal_order_uncaptured(order_id):
                for release in (
                    lambda: self.capacity_repository.release(event_id, stored_order.capacity_reservation_id, order_id),
                    lambda: reservation_token and self.discount_code_repository.release_reservation(
                        stored_order.discount_code_id, order_id, reservation_token),
                ):
                    try:
                        release()
                    except Exception:
                        # Never hide the PayPal error; an unreleased hold still expires or is reconciled.
                        logger.exception("Unable to release checkout state after declined payment")
            raise
        order_info = PayPalOrderInfo.from_payload(order_data)
        try:
            self.validate_capture_payload(order_info)
        except ValidationError as error:
            if order_info.capture.status in {"DECLINED", "FAILED"}:
                self.capacity_repository.release(event_id, stored_order.capacity_reservation_id, order_id)
                if reservation_token:
                    self.discount_code_repository.release_reservation(
                        stored_order.discount_code_id, order_id, reservation_token)
            self._debug("Capture validation failed for %s", order_id)
            self._update_order_status(order_id, order_info.status or "UNKNOWN")
            if order_info.capture.status == "DECLINED":
                declined = ValidationError("payment_declined")
                declined.details = ["Pagamento rifiutato, prova un altro metodo."]
                raise declined from error
            raise

        # PayPal has completed an irreversible capture at this point. Persist
        # that fact before any local validation or provisioning can fail, so a
        # retry cannot issue a second capture request.
        self.order_repository.mark_captured(order_id, order_info.payment_method or "unknown")
        if order_info.capture.final_capture is not True:
            raise ValidationError("Capture is not explicitly final: manual payment verification required")
        self._validate_capture_amount(order_info, stored_order)

        if stored_order.discount_code_id:
            self.discount_code_repository.consume_reservation(
                stored_order.discount_code_id, order_id, reservation_token)

        participants = self._participants_from_payload(stored_order.participants or [])
        membership_targets = self._participants_from_payload(stored_order.membership_targets or [])

        purchase_mode = stored_order.purchase_mode or EventPurchaseAccessType.PUBLIC
        purchase_id = self.save_purchase(
            order_id,
            order_info,
            event_id,
            purchase_mode,
            discount_code_id=stored_order.discount_code_id,
            discount_code=stored_order.discount_code,
            discount_amount=stored_order.discount_amount,
        )
        self.order_repository.set_purchase_id(order_id, purchase_id)
        self.capacity_repository.attach_purchase(event_id, stored_order.capacity_reservation_id, order_id, purchase_id)

        existing_memberships = self._membership_lookup_to_models(stored_order.membership_lookup or {})
        membership_refs = []
        if membership_targets:
            membership_refs = self.create_memberships_for_targets(
                membership_targets,
                stored_order.membership_fee,
                order_info.capture.create_time,
                purchase_id,
            )

        membership_ids = {
            membership.id
            for membership in existing_memberships.values()
            if membership.id
        }
        membership_ids.update(
            ref.membership_id for ref in membership_refs if ref.membership_id
        )
        self.purchase_repository.update_participants(
            purchase_id,
            len(participants),
            sorted(membership_ids),
        )

        self.handle_event_participants(
            event_id,
            participants,
            membership_refs,
            purchase_id,
            self._participant_price_from_order(stored_order),
            existing_memberships,
            price_original=stored_order.original_price,
            discount_code_id=stored_order.discount_code_id,
            discount_code=stored_order.discount_code,
            capacity_reservation_id=stored_order.capacity_reservation_id,
        )

        self.capacity_repository.complete(event_id, stored_order.capacity_reservation_id, order_id, purchase_id)
        self.order_repository.update_status(order_id, "COMPLETED")
        self._debug("Order %s processed and retained as terminal record", order_id)

        return order_capture_to_response(
            purchase_id=purchase_id,
            payment_method=order_info.payment_method or "unknown",
        )

    def _normalize_participants(
        self,
        participants: List[CheckoutParticipantDTO],
    ) -> List[CheckoutParticipantDTO]:
        normalized: List[CheckoutParticipantDTO] = []
        for participant in participants:
            normalized.append(
                CheckoutParticipantDTO.model_validate(
                    {
                        "name": participant.name.strip(),
                        "surname": participant.surname.strip(),
                        "email": normalize_email(participant.email),
                        "phone": normalize_phone(participant.phone),
                        "birthdate": participant.birthdate,
                        "newsletterConsent": participant.newsletter_consent,
                        "gender": participant.gender,
                        "gender_probability": participant.gender_probability,
                    }
                )
            )
        return normalized

    def _participants_from_payload(
        self,
        payloads: List[Dict[str, Any]],
    ) -> List[CheckoutParticipantDTO]:
        participants: List[CheckoutParticipantDTO] = []
        for payload in payloads:
            if isinstance(payload, dict):
                participants.append(CheckoutParticipantDTO.model_validate(payload))
        return participants

    def _determine_membership_targets(
        self,
        purchase_mode: EventPurchaseAccessType,
        participants: List[CheckoutParticipantDTO],
        validation_result,
    ) -> Tuple[List[CheckoutParticipantDTO], Dict[str, Membership]]:
        membership_lookup = validation_result.membership_docs or {}
        targets: List[CheckoutParticipantDTO] = []

        if (
            purchase_mode == EventPurchaseAccessType.ONLY_ALREADY_REGISTERED_MEMBERS
            and validation_result.non_members
        ):
            raise ValidationError(
                "Evento riservato ai membri: i seguenti partecipanti non risultano tesserati o attivi: "
                + ", ".join(validation_result.non_members)
            )

        if purchase_mode == EventPurchaseAccessType.ONLY_MEMBERS:
            for participant in participants:
                email = normalize_email(participant.email)
                if not email or email not in membership_lookup:
                    targets.append(participant)

        if purchase_mode == EventPurchaseAccessType.ON_REQUEST:
            raise ValidationError("Acquisto non disponibile: evento on request")

        return targets, membership_lookup

    def _compute_total(
        self,
        event: Event,
        participants: List[CheckoutParticipantDTO],
        membership_targets: List[CheckoutParticipantDTO],
        membership_fee: Optional[float],
    ) -> float:
        price = float(event.price or 0)
        fee = float(event.fee or 0)
        count = len(participants)
        total = count * (price + fee)
        return total

    def capture_paypal_order(self, order_id):
        try:
            order = self._get_paypal_gateway().capture_order(order_id)
        except ApiException as exc:
            status = getattr(exc, "response_code", None)
            log_external_error(
                service="PayPal",
                operation="capture_order_event",
                source="services.payments.event_payment_service.capture_paypal_order",
                message=f"Failed to capture order (status: {status})",
                status_code=status,
                payload=str(exc),
                context={"order_id": order_id},
            )
            error = ExternalServiceError(f"Failed to capture order (status: {status})")
            error.provider_status = status
            raise error from exc
        if not (200 <= order.status_code < 300):
            log_external_error(
                service="PayPal",
                operation="capture_order_event",
                source="services.payments.event_payment_service.capture_paypal_order",
                message=f"Failed to capture order (status: {order.status_code})",
                status_code=order.status_code,
                payload=str(order.payload),
                context={"order_id": order_id},
            )
            raise ExternalServiceError(
                f"Failed to capture order (status: {order.status_code})"
            )
        return order.payload

    def _paypal_order_uncaptured(self, order_id) -> bool:
        """True only when PayPal itself reports the order with no capture at all."""
        try:
            response = self._get_paypal_gateway().get_order(order_id)
            if not 200 <= response.status_code < 300:
                return False
            body = response.payload
            if not body.get("purchase_units") or body.get("id") != order_id or body.get("status") not in {
                    "CREATED", "APPROVED", "PAYER_ACTION_REQUIRED", "VOIDED"}:
                return False
            return not any((unit.get("payments") or {}).get("captures") for unit in body.get("purchase_units") or [])
        except Exception:
            logger.warning("Unable to verify uncaptured PayPal order %s", order_id)
            return False

    def validate_capture_payload(self, order_info: PayPalOrderInfo) -> None:
        if order_info.status != "COMPLETED":
            raise ValidationError(
                f"Payment not completed (order={order_info.status}, capture={order_info.capture.status}, id={order_info.capture.capture_id})."
            )
        if (
            order_info.capture.status != "COMPLETED"
            or not order_info.capture.capture_id
        ):
            raise ValidationError(
                f"Payment not completed (order={order_info.status}, capture={order_info.capture.status}, id={order_info.capture.capture_id})."
            )

    def _validate_capture_amount(
        self,
        order_info: PayPalOrderInfo,
        stored_order: EventOrder,
    ) -> None:
        try:
            captured = Decimal(str(order_info.capture.amount_value))
            expected = Decimal(str(stored_order.total))
        except (InvalidOperation, TypeError, ValueError) as exc:
            raise ValidationError("Captured amount or stored total cannot be verified") from exc
        if not captured.is_finite() or not expected.is_finite() or captured < 0 or expected < 0:
            raise ValidationError("Captured amount and stored total must be finite and non-negative")
        try:
            with localcontext() as context:
                # Round outward: an excess over one cent must not round onto the boundary.
                context.rounding = ROUND_UP
                difference = max(captured, expected) - min(captured, expected)
        except DecimalException as exc:
            raise ValidationError("Captured amount or stored total cannot be compared safely") from exc
        if difference > Decimal("0.01"):
            logger.error(
                "Amount mismatch: captured=%.2f expected=%.2f (order_id=%s)",
                captured,
                expected,
                order_info.capture.capture_id,
            )
            raise ValidationError(
                f"Captured amount ({captured}) does not match expected amount ({expected})"
            )

    def save_purchase(
        self, order_id: str, order_info: PayPalOrderInfo, event_id: str,
        purchase_mode: EventPurchaseAccessType, discount_code_id: Optional[str] = None,
        discount_code: Optional[str] = None, discount_amount: Optional[float] = None,
    ) -> str:
        return self.purchase_repository.create_for_order(self._purchase_model(
            order_id, order_info, event_id, purchase_mode, discount_code_id,
            discount_code, discount_amount))

    def _purchase_model(
        self,
        order_id: str,
        order_info: PayPalOrderInfo,
        event_id: str,
        purchase_mode: EventPurchaseAccessType,
        discount_code_id: Optional[str] = None,
        discount_code: Optional[str] = None,
        discount_amount: Optional[float] = None,
    ) -> EventPurchase:
        purchase = EventPurchase(
            payer_name=order_info.payer.given_name,
            payer_surname=order_info.payer.surname,
            payer_email=order_info.payer.email,
            amount_total=order_info.capture.amount_value,
            currency=order_info.capture.currency_code,
            paypal_fee=order_info.capture.paypal_fee,
            net_amount=order_info.capture.net_amount,
            transaction_id=order_info.capture.capture_id,
            order_id=order_id,
            status=order_info.status,
            timestamp=order_info.capture.create_time,
            ref_id=event_id,
            payment_method=order_info.payment_method,
            capture_status=order_info.capture.status,
            event_id=event_id,
            event_purchase_type=purchase_mode,
            discount_code_id=discount_code_id,
            discount_code=discount_code,
            discount_amount=discount_amount,
        )
        return purchase

    def create_memberships_for_targets(
        self,
        targets: List[CheckoutParticipantDTO],
        membership_fee,
        capture_time: str,
        purchase_id: str,
    ) -> List[MembershipRef]:
        membership_refs: List[MembershipRef] = []
        processed_emails = set()
        fee_value = float(membership_fee) if membership_fee is not None else None
        for person in targets:
            # I target sono i partecipanti che devono ottenere o rinnovare la membership dal pagamento evento.
            normalized_email = normalize_email(person.email)
            if normalized_email in processed_emails:
                continue
            processed_emails.add(normalized_email)
            existing = (
                self.membership_repository.find_by_email(normalized_email)
                if normalized_email
                else None
            )

            end_date = calculate_end_of_year(capture_time)
            if not end_date:
                fallback_year = datetime.now(timezone.utc).year
                end_date = f"31-12-{fallback_year}"

            if existing:
                if membership_matches_year(existing, datetime.now(timezone.utc).year):
                    raise ConflictError("Tesseramento cambiato dopo l'incasso: verifica amministratore richiesta")
                # Il payment decide che serve un rinnovo, ma la regola resta nel MembershipsService.
                renewed = self._get_memberships_service().renew_existing(
                    existing,
                    RenewMembershipCommand(
                        membership_id=existing.id,
                        start_date=capture_time,
                        end_date=end_date,
                        purchase_id=purchase_id,
                        fee=fee_value,
                        membership_type=PurchaseTypes.EVENT.value,
                        send_card=True,
                        invalidate_wallet=True,
                        create_wallet=False,
                        name=person.name,
                        surname=person.surname,
                        phone=person.phone,
                        birthdate=person.birthdate,
                    ),
                )
                membership_refs.append(
                    MembershipRef(
                        email=normalized_email,
                        membership_id=renewed.id or existing.id,
                    )
                )
                continue

            # Nessuna membership trovata: dal target pagamento nasce una nuova membership completa.
            renewal_record = build_renewal_record(
                start_date=capture_time,
                end_date=end_date,
                purchase_id=purchase_id,
                fee=fee_value,
            )
            membership = Membership(
                renewals=[renewal_record],
                name=person.name,
                surname=person.surname,
                email=normalized_email,
                phone=person.phone,
                birthdate=person.birthdate,
                newsletter_consent=person.newsletter_consent,
                start_date=capture_time,
                end_date=end_date,
                subscription_valid=True,
                membership_sent=False,
                send_card_on_create=True,
                membership_type=PurchaseTypes.EVENT.value,
                purchase_id=purchase_id,
                purchases=[purchase_id],
                attended_events=[],
                membership_fee=fee_value,
                membership_years=membership_years_from_renewals(
                    [renewal_record],
                    fallback_start_date=capture_time,
                    fallback_end_date=end_date,
                ),
            )
            membership_id = self.membership_repository.create_from_model(membership)
            membership_refs.append(
                MembershipRef(email=normalized_email, membership_id=membership_id)
            )
        return membership_refs

    def handle_event_participants(
        self, event_id: str, participants: List[CheckoutParticipantDTO],
        membership_refs: List[MembershipRef], purchase_id: str, price: float,
        existing_memberships: Dict[str, Membership], price_original: Optional[float] = None,
        discount_code_id: Optional[str] = None, discount_code: Optional[str] = None,
        capacity_reservation_id: Optional[str] = None,
    ):
        models = self._event_participants(event_id, participants, membership_refs, purchase_id,
            price, existing_memberships, price_original, discount_code_id, discount_code)
        for index, participant in enumerate(models):
            if participant.membership_id:
                self.membership_repository.add_attended_event_and_purchase(
                    participant.membership_id, event_id, purchase_id)
            self.participant_repository.create_for_purchase(event_id, participant, index,
                capacity_reservation_id=capacity_reservation_id)

    def _event_participants(
        self,
        event_id: str,
        participants: List[CheckoutParticipantDTO],
        membership_refs: List[MembershipRef],
        purchase_id: str,
        price: float,
        existing_memberships: Dict[str, Membership],
        price_original: Optional[float] = None,
        discount_code_id: Optional[str] = None,
        discount_code: Optional[str] = None,
    ):
        membership_map = {
            ref.email: ref.membership_id
            for ref in (membership_refs or [])
            if ref.email
        }
        existing_map = {
            email: membership.id
            for email, membership in existing_memberships.items()
            if membership.id
        }

        result = []
        for index, participant_dto in enumerate(participants):
            normalized_email = normalize_email(participant_dto.email)
            membership_id = (
                membership_map.get(normalized_email)
                or existing_map.get(normalized_email)
            )
            participant = EventParticipant(
                event_id=event_id,
                name=participant_dto.name,
                surname=participant_dto.surname,
                email=participant_dto.email,
                phone=participant_dto.phone,
                birthdate=participant_dto.birthdate,
                membership_included=bool(membership_id),
                ticket_sent=False,
                location_sent=False,
                purchase_id=purchase_id,
                checkout_index=index,
                price=price,
                price_original=price_original,
                discount_code_id=discount_code_id,
                discount_code=discount_code,
                payment_method=PaymentMethod.WEBSITE,
                newsletter_consent=participant_dto.newsletter_consent,
                created_at=firestore.SERVER_TIMESTAMP,
            )
            if membership_id:
                participant.membership_id = membership_id
            result.append(participant)
        return result

    def _participant_price_from_order(self, stored_order: EventOrder) -> float:
        if stored_order.discount_code_id and stored_order.discount_amount is not None:
            original = float(stored_order.original_price if stored_order.original_price is not None else stored_order.event_price or 0)
            return round(original - float(stored_order.discount_amount or 0), 2)
        return float(stored_order.event_price or 0)

    def _update_order_status(self, order_id, status):
        try:
            self.order_repository.update_status(order_id, status)
        except Exception:
            logger.warning("Unable to update order status for %s", order_id)


def create_order_event_service(
    req_json: PreOrderDTO,
    event_data: Optional[Event] = None,
):
    return EventPaymentService.instance().create_order_event(req_json, event_data)


def capture_order_event_service(req_json: OrderCaptureDTO):
    return EventPaymentService.instance().capture_order_event(req_json)
