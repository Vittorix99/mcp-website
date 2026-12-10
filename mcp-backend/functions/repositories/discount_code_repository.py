from __future__ import annotations

from datetime import datetime, timedelta, timezone
from uuid import uuid4
from typing import Any, Dict, List, Optional

from google.cloud import firestore
from google.cloud.firestore_v1 import FieldFilter
from google.api_core.exceptions import Aborted, FailedPrecondition

from config.firebase_config import db
from errors.service_errors import ConflictError, NotFoundError, ValidationError
from models import DiscountCode, DiscountType
from repositories.base import BaseRepository


class DiscountCodeRepository(BaseRepository[DiscountCode]):
    def __init__(self):
        super().__init__("discount_codes", DiscountCode)

    def _normalize_code(self, code: str) -> str:
        return (code or "").strip().upper()

    def _data_to_model(self, event_id: str, data: Dict[str, Any], admin_uid: str) -> DiscountCode:
        return DiscountCode(
            event_id=event_id,
            code=self._normalize_code(data.get("code")),
            discount_type=DiscountType(data.get("discount_type")),
            discount_value=float(data.get("discount_value")),
            max_uses=int(data.get("max_uses")),
            used_count=0,
            is_active=True,
            restricted_membership_id=data.get("restricted_membership_id"),
            restricted_email=(data.get("restricted_email") or None),
            members_only=bool(data.get("members_only", False)),
            created_at=firestore.SERVER_TIMESTAMP,
            created_by=admin_uid,
            updated_at=firestore.SERVER_TIMESTAMP,
            updated_by=admin_uid,
        )

    def create(self, event_id: str, data: Dict[str, Any], admin_uid: str) -> DiscountCode:
        code = self._normalize_code(data.get("code"))
        existing = (
            self.collection.where(filter=FieldFilter("event_id", "==", event_id))
            .where(filter=FieldFilter("code", "==", code))
            .limit(1)
            .get()
        )
        if existing:
            raise ConflictError("Codice già esistente per questo evento")

        ref = self.collection.document()
        model = self._data_to_model(event_id, {**data, "code": code}, admin_uid)
        self._write_restriction(ref, model.to_firestore(include_none=True), create=True)
        model.id = ref.id
        return model

    def _write_restriction(self, ref, payload, *, create=False):
        def write():
            previous = ref.get()
            if not create and not previous.exists:
                raise NotFoundError('Codice sconto non trovato')
            before = previous.to_dict() or {}
            effective = {**before, **payload}
            member = None
            if effective.get('restrictedMembershipId'):
                member = db.collection('memberships').document(effective['restrictedMembershipId']).get()
                if not member.exists:
                    raise ConflictError('Socio non più presente: ricaricare i dati')
            if not create and 'maxUses' in payload:
                occupied = int(before.get('usedCount') or 0) + len(self._live_reservations(before))
                if int(payload['maxUses']) < occupied:
                    raise ValidationError('max_uses non può essere minore degli utilizzi consumati e prenotati')
            if member is not None:
                batch = db.batch()
                batch.update(member.reference, {'integrityRevision': firestore.Increment(1)},
                             option=db.write_option(last_update_time=member.update_time))
                if create:
                    batch.create(ref, payload)
                else:
                    batch.update(ref, payload, option=db.write_option(last_update_time=previous.update_time))
                batch.commit()
            elif create:
                ref.create(payload)
            else:
                ref.update(payload, option=db.write_option(last_update_time=previous.update_time))

        self._retry_write(write)

    def get_by_id(self, discount_code_id: str) -> Optional[DiscountCode]:
        return super().get_by_id(discount_code_id)

    def get_by_code_and_event(self, code: str, event_id: str) -> Optional[DiscountCode]:
        matches = (
            self.collection.where(filter=FieldFilter("event_id", "==", event_id))
            .where(filter=FieldFilter("code", "==", self._normalize_code(code)))
            .limit(1)
            .get()
        )
        if not matches:
            return None
        return self._model_from_snapshot(matches[0])

    def find_active_members_only(self, event_id: str) -> Optional[DiscountCode]:
        docs = (
            self.collection.where(filter=FieldFilter("event_id", "==", event_id))
            .where(filter=FieldFilter("membersOnly", "==", True))
            .where(filter=FieldFilter("isActive", "==", True))
            .stream()
        )
        for doc in docs:
            model = self._model_from_snapshot(doc)
            if int(model.used_count or 0) < int(model.max_uses or 0):
                return model
        return None

    def list_by_event(self, event_id: str) -> List[DiscountCode]:
        docs = (
            self.collection.where(filter=FieldFilter("event_id", "==", event_id))
            .stream()
        )
        models = [self._model_from_snapshot(doc) for doc in docs]
        return sorted(models, key=lambda item: str(item.created_at or ""))

    def update(self, discount_code_id: str, data: Dict[str, Any], admin_uid: str) -> DiscountCode:
        allowed = {
            "is_active": "isActive",
            "max_uses": "maxUses",
            "discount_value": "discountValue",
            "discount_type": "discountType",
            "restricted_membership_id": "restrictedMembershipId",
            "restricted_email": "restrictedEmail",
            "members_only": "membersOnly",
        }
        payload: Dict[str, Any] = {}
        for key, firestore_key in allowed.items():
            if key not in data:
                continue
            value = data[key]
            if key == "discount_type" and value is not None:
                value = DiscountType(value).value
            payload[firestore_key] = value

        if not payload:
            raise ValueError("No update fields provided")

        payload["updatedAt"] = firestore.SERVER_TIMESTAMP
        payload["updatedBy"] = admin_uid
        doc_ref = self.collection.document(discount_code_id)
        self._write_restriction(doc_ref, payload)
        updated = self.get_by_id(discount_code_id)
        if not updated:
            raise NotFoundError("Codice sconto non trovato")
        return updated

    @staticmethod
    def _retry_write(operation):
        for _ in range(5):
            try:
                return operation()
            except (FailedPrecondition, Aborted):
                continue
        raise ConflictError("Codice sconto modificato contemporaneamente, riprova")

    @staticmethod
    def _live_reservations(data, now=None):
        now = now or datetime.now(timezone.utc)
        # Only a worker that has not started capture may lose its lease.
        return {
            key: value for key, value in (data.get("reservations") or {}).items()
            if value["state"] == "capturing" or value["expiresAt"] > now
        }

    def reserve_usage(self, discount_code_id: str, order_id: str) -> str:
        return self._reservation_operation(discount_code_id, order_id, "reserve")

    def begin_capture(self, discount_code_id: str, order_id: str, token: str) -> None:
        self._reservation_operation(discount_code_id, order_id, "capture", token)

    def release_reservation(self, discount_code_id: str, order_id: str, token: str) -> None:
        self._reservation_operation(discount_code_id, order_id, "release", token)

    def reconcile_usage(self, discount_code_id: str, order_id: str) -> None:
        self._reservation_operation(discount_code_id, order_id, "recover")

    def consume_reservation(self, discount_code_id: str, order_id: str, token: str) -> None:
        self._reservation_operation(discount_code_id, order_id, "consume", token)

    def _reservation_operation(self, discount_code_id, order_id, operation, token=None):
        doc_ref = self.collection.document(discount_code_id)
        receipt_ref = doc_ref.collection("reservation_receipts").document(order_id)

        def _change():
            snapshot = doc_ref.get()
            receipt_snapshot = receipt_ref.get()

            def _save(changes, receipt=None):
                # Every receipt change shares this versioned atomic batch, so a
                # stale read can never overwrite a completed/released attempt.
                batch = db.batch()
                batch.update(doc_ref, changes, option=db.write_option(last_update_time=snapshot.update_time))
                if receipt is not None:
                    batch.set(receipt_ref, receipt)
                batch.commit()

            if not snapshot.exists:
                raise NotFoundError("Codice sconto non trovato")
            data = snapshot.to_dict() or {}
            receipt = receipt_snapshot.to_dict() or {}
            now = datetime.now(timezone.utc)
            reservations = self._live_reservations(data, now)
            current = reservations.get(order_id)
            used = int(data.get("usedCount") or 0)
            if operation == "reserve":
                if receipt.get("state") == "consumed":
                    raise ConflictError("Utilizzo sconto già consumato per questo ordine")
                if current:
                    return current["token"]
                if not data.get("isActive", True) or used + len(reservations) >= int(data.get("maxUses") or 0):
                    raise ConflictError("Codice sconto esaurito, riprova senza codice sconto")
                new_token = uuid4().hex
                reservations[order_id] = {
                    "token": new_token, "state": "reserved",
                    "expiresAt": now + timedelta(minutes=15),
                }
                _save({"reservations": reservations})
                return new_token

            effective_token = token
            if operation == "recover":
                if not current and receipt.get("state") == "consumed":
                    return
                if not current or current["state"] != "capturing":
                    raise ConflictError("Discount usage cannot be attributed to this order: manual verification required")
                effective_token = current["token"]
            terminal = "consumed" if operation in {"consume", "recover"} else "released"
            if not current and operation != "capture" and receipt == {"token": effective_token, "state": terminal}:
                return
            if not current or current["token"] != effective_token:
                raise ConflictError("Prenotazione sconto scaduta o sostituita")
            if operation == "capture":
                if current["state"] != "reserved":
                    raise ConflictError("Cattura sconto già in corso: verifica pagamento richiesta")
                current["state"] = "capturing"
                _save({"reservations": reservations})
                return
            if current["state"] != "capturing":
                raise ConflictError("Cattura sconto non iniziata")
            del reservations[order_id]
            changes = {"reservations": reservations}
            if operation in {"consume", "recover"}:
                changes.update(usedCount=used + 1, updatedAt=firestore.SERVER_TIMESTAMP)
            _save(changes, {"token": effective_token, "state": terminal})

        return self._retry_write(_change)
