import logging
from typing import Dict, Optional

from errors.service_errors import NotFoundError, ValidationError
from interfaces.repositories import MembershipRepositoryProtocol, ParticipantRepositoryProtocol
from interfaces.services import Pass2UServiceProtocol
from repositories.membership_repository import MembershipRepository
from repositories.participant_repository import ParticipantRepository
from services.memberships.pass2u_service import Pass2UError, build_pass2u_service
from utils.safe_logging import redact_sensitive


class MergeService:
    def __init__(
        self,
        membership_repository: Optional[MembershipRepositoryProtocol] = None,
        participant_repository: Optional[ParticipantRepositoryProtocol] = None,
        pass2u_service: Optional[Pass2UServiceProtocol] = None,
    ):
        self.logger = logging.getLogger("MergeService")
        self.membership_repository = membership_repository or MembershipRepository()
        self.participant_repository = participant_repository or ParticipantRepository()
        self._pass2u_service = pass2u_service

    @property
    def pass2u_service(self):
        if self._pass2u_service is None:
            self._pass2u_service = build_pass2u_service()
        return self._pass2u_service

    @pass2u_service.setter
    def pass2u_service(self, service):
        self._pass2u_service = service

    def merge(self, source_id: str, target_id: str, choices: Optional[Dict[str, str]] = None) -> Dict[str, object]:
        source_id = (source_id or "").strip()
        target_id = (target_id or "").strip()

        if not source_id or not target_id:
            raise ValidationError("source_id e target_id sono obbligatori")
        if source_id == target_id:
            raise ValidationError("source_id e target_id devono essere diversi")

        source = self.membership_repository.get(source_id)
        if not source:
            raise NotFoundError("Membership sorgente non trovata")
        target = self.membership_repository.get(target_id)
        if not target:
            raise NotFoundError("Membership destinazione non trovata")

        result = self.membership_repository.merge_atomic(source_id, target_id, choices)
        participants_updated = result['participants_updated']
        merged_years = result['membership_years']
        # Provider effects follow the atomic database commit, never a rejected merge.
        source_wallet_voided = True
        for pass_id in set(result['old_wallet_ids']):
            try:
                if not self.pass2u_service.invalidate_membership_pass(pass_id):
                    source_wallet_voided = False
            except Exception as exc:
                source_wallet_voided = False
                self.logger.warning("Invalidazione wallet fallita (non bloccante): %s", redact_sensitive(str(exc)))

        # Il pass del target si riattiva e si aggiorna (il suo codice a barre e' l'id); si crea solo se manca.
        wallet_pass_id = wallet_url = wallet_error = None
        wallet_status = "failed"
        try:
            refreshed_target = self.membership_repository.get(target_id)
            wallet_pass_id, wallet_url = refreshed_target.wallet_pass_id, refreshed_target.wallet_url
            wallet = self.pass2u_service.ensure_membership_pass(
                target_id, refreshed_target, existing_pass_id=refreshed_target.wallet_pass_id)
            wallet_pass_id, wallet_url = wallet.pass_id, wallet.wallet_url
            self.membership_repository.set_wallet(target_id, wallet_pass_id, wallet_url)
            wallet_status = "ok"
        except Pass2UError as exc:
            wallet_error = str(exc)
            self.logger.warning("Wallet target non aggiornato (non bloccante): %s", wallet_error)
        except Exception as exc:
            wallet_error = "Wallet non aggiornato: errore imprevisto"
            self.logger.warning("Wallet target non aggiornato (non bloccante): %s", redact_sensitive(str(exc)))

        return {
            "message": "Merge completato",
            "source_id": source_id,
            "target_id": target_id,
            "participants_updated": participants_updated,
            "wallet_pass_id": wallet_pass_id,
            "wallet_url": wallet_url,
            "wallet_status": wallet_status,
            "wallet_error": wallet_error,
            "source_wallet_voided": source_wallet_voided,
            "membership_years": merged_years,
        }
