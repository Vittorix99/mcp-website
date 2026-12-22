import hashlib
import logging
from typing import Optional

from config.external_services import PASS2U_API_KEY
from config.firebase_config import db
from config.runtime_settings import (
    ProviderMode,
    RuntimeConfigurationError,
    RuntimeSettings,
    get_provider_settings,
)
from models import Membership, MembershipPass, MembershipPassResult
from clients.pass2u_client import Pass2URoutes
from services.core.error_logs_service import log_external_error
from utils.events_utils import to_iso8601_datetime


DUPLICATE_BARCODE_MESSAGE = (
    "Esiste già un pass Pass2U con il codice a barre di questa tessera ma non è collegato: "
    "collegalo o annullalo da Pass2U"
)


class Pass2UError(Exception):
    """Errore Pass2U con un messaggio gia' leggibile dall'admin."""


class Pass2UPassNotFound(Pass2UError):
    """Il pass salvato non esiste nel modello corrente (cancellato o creato con un altro modello)."""


class Pass2UService:
    def __init__(self, api_key: str | None = None):
        self._api_key = api_key

    def _get_model_id(self) -> str:
        """
        Legge il model_id attivo da Firestore:
          membership_settings/current_model → model_id (string)
        Va settato dal frontend quando si cambia modello Pass2U.
        """
        doc = db.collection("membership_settings").document("current_model").get()
        if not doc.exists:
            raise RuntimeError("Documento membership_settings/current_model non trovato in Firestore")
        model_id = doc.to_dict().get("model_id")
        if not model_id:
            raise RuntimeError("Campo model_id mancante in membership_settings/current_model")
        return str(model_id)

    def _key(self) -> str:
        api_key = self._api_key if self._api_key is not None else PASS2U_API_KEY
        if not api_key:
            raise RuntimeError("PASS2U_API_KEY non configurata")
        return api_key

    def _pass_payload(self, membership_id: str, membership: Membership) -> tuple[dict, Optional[str]]:
        # expirationDate e validity (field DateTime nel model) devono essere ISO 8601.
        expiration_date = to_iso8601_datetime(membership.end_date)
        membership_pass = MembershipPass.from_membership(
            membership_id=membership_id,
            membership=membership,
            validity=expiration_date or (membership.end_date or ""),
        )
        return membership_pass.to_pass2u_payload(expiration_date=expiration_date), expiration_date

    def _error(self, result, operation: str, context: dict) -> Pass2UError:
        text = result.error_message or ""
        logging.error("[Pass2U] %s failed (status=%s): %s", operation, result.status_code, text or result.payload)
        log_external_error(
            service="Pass2U",
            operation=operation,
            source=f"services.memberships.pass2u_service.{operation}",
            message=text or f"Pass2U {operation} failed",
            status_code=result.status_code,
            payload=result.payload,
            context=context,
        )
        if "duplicated barcode" in text.lower():
            return Pass2UError(DUPLICATE_BARCODE_MESSAGE)
        return Pass2UError(f"Pass2U ha risposto {result.status_code}: {text or 'errore sconosciuto'}")

    def _create(self, membership_id: str, membership: Membership) -> MembershipPassResult:
        model_id = self._get_model_id()
        payload, _ = self._pass_payload(membership_id, membership)
        result = Pass2URoutes.create_pass(model_id=model_id, api_key=self._key(), body=payload)
        if not result.ok:
            # Il testo "on create pass" e' cercato dall'alert membership-email-failures: non cambiarlo.
            logging.error("[Pass2U] HTTP %s on create pass (membership=%s, model=%s)", result.status_code, membership_id, model_id)
            raise self._error(result, "create_membership_pass", {"membership_id": membership_id, "model_id": model_id})
        data = result.payload if isinstance(result.payload, dict) else {}
        pass_id = data.get("passId")
        if not pass_id:
            logging.error("[Pass2U] Missing passId in success response (membership=%s, model=%s)", membership_id, model_id)
            raise Pass2UError("Pass2U non ha restituito l'id del pass")
        return MembershipPassResult.from_pass_id(pass_id)

    def update_membership_pass(
        self, pass_id: str, membership_id: str, membership: Membership
    ) -> MembershipPassResult:
        """Riattiva e aggiorna un pass esistente (un pass annullato tiene il suo codice a barre)."""
        model_id = self._get_model_id()
        api_key = self._key()
        payload, expiration_date = self._pass_payload(membership_id, membership)
        body = {"voided": False, "fields": payload["fields"]}
        if expiration_date:
            body["expirationDate"] = expiration_date
        result = Pass2URoutes.update_pass(model_id, pass_id, api_key, body)
        if not result.ok and expiration_date and result.status_code in (400, 422):
            # shortcut: expirationDate non verificato in produzione su PUT; se rifiutato si aggiornano solo i campi.
            body.pop("expirationDate")
            result = Pass2URoutes.update_pass(model_id, pass_id, api_key, body)
        if result.status_code == 404:
            raise Pass2UPassNotFound(f"Pass2U non trova il pass {pass_id} nel modello {model_id}")
        if not result.ok:
            raise self._error(result, "update_membership_pass", {"pass_id": pass_id, "model_id": model_id})
        return MembershipPassResult.from_pass_id(pass_id)

    def ensure_membership_pass(
        self, membership_id: str, membership: Membership, existing_pass_id: Optional[str] = None
    ) -> MembershipPassResult:
        """Riusa il pass della tessera se esiste, altrimenti lo crea. Solleva Pass2UError."""
        try:
            if existing_pass_id:
                try:
                    return self.update_membership_pass(existing_pass_id, membership_id, membership)
                except Pass2UPassNotFound:
                    logging.warning("[Pass2U] pass %s non trovato: ne creo uno nuovo", existing_pass_id)
            return self._create(membership_id, membership)
        except Pass2UError:
            raise
        except RuntimeError as exc:
            # Configurazione mancante (chiave o modello): il messaggio e' gia' chiaro, non e' un guasto di rete.
            raise Pass2UError(str(exc)) from exc
        except Exception as exc:
            logging.error("[Pass2U] ensure_membership_pass failed for %s: %s", membership_id, exc)
            log_external_error(
                service="Pass2U",
                operation="ensure_membership_pass",
                source="services.memberships.pass2u_service.ensure_membership_pass",
                message=str(exc),
                status_code=0,
                context={"membership_id": membership_id},
            )
            raise Pass2UError("Pass2U non raggiungibile o risposta non valida") from exc

    def create_membership_pass(
        self,
        membership_id: str,
        membership: Membership,
    ) -> Optional[MembershipPassResult]:
        """Crea una tessera wallet. Restituisce None se fallisce; non solleva mai."""
        try:
            return self._create(membership_id, membership)
        except Exception as exc:
            logging.error(f"[Pass2U] create_membership_pass failed for {membership_id}: {exc}")
            return None

    def invalidate_membership_pass(self, pass_id: str) -> bool:
        """
        Annulla un pass (PUT voided=true). True se annullato, False altrimenti.
        Non solleva mai eccezioni verso l'esterno.
        """
        try:
            model_id = self._get_model_id()
            result = Pass2URoutes.invalidate_pass(
                model_id=model_id,
                pass_id=pass_id,
                api_key=self._key(),
            )
            if not result.ok:
                # 404 incluso: con il modello sbagliato il pass esiste ancora, non e' "gia' eliminato".
                logging.error(
                    "[Pass2U] invalidate failed for %s (status=%s): %s",
                    pass_id,
                    result.status_code,
                    result.error_message or result.payload,
                )
                log_external_error(
                    service="Pass2U",
                    operation="invalidate_membership_pass",
                    source="services.memberships.pass2u_service.invalidate_membership_pass",
                    message=result.error_message or "Pass2U invalidate failed",
                    status_code=result.status_code,
                    payload=result.payload,
                    context={"pass_id": pass_id},
                )
                return False

            logging.info(f"[Pass2U] Pass {pass_id} annullato con successo")
            return True

        except Exception as e:
            logging.error(f"[Pass2U] invalidate_membership_pass failed for {pass_id}: {e}")
            log_external_error(
                service="Pass2U",
                operation="invalidate_membership_pass",
                source="services.memberships.pass2u_service.invalidate_membership_pass",
                message=str(e),
                status_code=0,
                context={"pass_id": pass_id},
            )
            return False


class FakePass2UService:
    """Deterministic local Pass2U substitute that never accesses external state."""

    def create_membership_pass(
        self, membership_id: str, membership: Membership
    ) -> MembershipPassResult:
        del membership
        pass_id = "FAKE-" + hashlib.sha256(membership_id.encode()).hexdigest()[:16]
        wallet_url = f"http://127.0.0.1:3000/local-wallet/{membership_id}"
        return MembershipPassResult(
            pass_id=pass_id,
            wallet_url=wallet_url,
            apple_wallet_url=wallet_url,
            google_wallet_url=wallet_url,
        )

    def update_membership_pass(
        self, pass_id: str, membership_id: str, membership: Membership
    ) -> MembershipPassResult:
        del membership
        wallet_url = f"http://127.0.0.1:3000/local-wallet/{membership_id}"
        return MembershipPassResult(
            pass_id=pass_id,
            wallet_url=wallet_url,
            apple_wallet_url=wallet_url,
            google_wallet_url=wallet_url,
        )

    def ensure_membership_pass(
        self, membership_id: str, membership: Membership, existing_pass_id: Optional[str] = None
    ) -> MembershipPassResult:
        if existing_pass_id:
            return self.update_membership_pass(existing_pass_id, membership_id, membership)
        return self.create_membership_pass(membership_id, membership)

    def invalidate_membership_pass(self, pass_id: str) -> bool:
        return pass_id.startswith("FAKE-")


class DisabledPass2UService:
    """No-op Pass2U implementation for environments where the provider is off."""

    def create_membership_pass(
        self, membership_id: str, membership: Membership
    ) -> None:
        return None

    def ensure_membership_pass(
        self, membership_id: str, membership: Membership, existing_pass_id: Optional[str] = None
    ) -> MembershipPassResult:
        raise Pass2UError("Wallet Pass2U disattivato in questo ambiente")

    def invalidate_membership_pass(self, pass_id: str) -> bool:
        return False


def build_pass2u_service(settings: RuntimeSettings | None = None):
    settings = settings or get_provider_settings("pass2u")
    provider = settings.providers
    if provider.pass2u == ProviderMode.FAKE:
        return FakePass2UService()
    if provider.pass2u == ProviderMode.DISABLED:
        return DisabledPass2UService()
    if provider.pass2u in {ProviderMode.LIVE, ProviderMode.STAGING}:
        if provider.pass2u_api_key is None:
            raise RuntimeConfigurationError("Missing required runtime setting: PASS2U_API_KEY")
        return Pass2UService(api_key=provider.pass2u_api_key.get_secret_value())
    raise RuntimeConfigurationError("Unsupported runtime setting: PASS2U_MODE")
