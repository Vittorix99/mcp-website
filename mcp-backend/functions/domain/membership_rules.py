from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, Iterable, List, Optional, Tuple

from models import Membership
from utils.events_utils import is_minor


def get_minor_validation_error(birthdate: Optional[str]) -> Optional[str]:
    if not birthdate or is_minor(birthdate):
        return "Utente minorenne non ammesso"
    return None


def get_missing_contact_validation_error(email: Optional[str], phone: Optional[str]) -> Optional[str]:
    if not email and not phone:
        return "Email o telefono obbligatorio"
    return None


def resolve_membership_contact_conflict(
    *,
    current_membership_id: Optional[str],
    email_membership: Optional[Membership],
    phone_membership: Optional[Membership],
) -> Optional[Tuple[str, Membership]]:
    if email_membership and email_membership.id != current_membership_id:
        return ("email", email_membership)
    if phone_membership and phone_membership.id != current_membership_id:
        return ("phone", phone_membership)
    return None


def parse_year_from_value(value: Any) -> Optional[int]:
    """Estrae un anno da ISO string, date `gg-mm-aaaa` o timestamp Firestore."""
    if value is None:
        return None

    if hasattr(value, "to_datetime"):
        try:
            return value.to_datetime().year
        except Exception:
            return None

    if hasattr(value, "year") and not isinstance(value, str):
        try:
            return int(value.year)
        except Exception:
            return None

    raw = str(value).strip()
    if not raw:
        return None

    for parser in (
        lambda item: datetime.fromisoformat(item.replace("Z", "+00:00")),
        lambda item: datetime.strptime(item, "%d-%m-%Y"),
        lambda item: datetime.strptime(item, "%Y-%m-%d"),
    ):
        try:
            return parser(raw).year
        except Exception:
            continue
    return None


def parse_membership_year(start_date: Optional[str], end_date: Optional[str] = None) -> Optional[int]:
    """Ricava l'anno associativo dalle date salvate sul model membership."""
    return parse_year_from_value(start_date) or parse_year_from_value(end_date)


def build_renewal_record(
    *,
    start_date: str,
    end_date: str,
    purchase_id: Optional[str],
    fee: Optional[float],
    year: Optional[int] = None,
) -> Dict[str, Any]:
    """Crea una voce storica di rinnovo, usata sia dal flusso admin sia dai pagamenti."""
    resolved_year = year or parse_membership_year(start_date, end_date)
    return {
        "year": resolved_year,
        "start_date": start_date,
        "end_date": end_date,
        "purchase_id": purchase_id,
        "fee": fee,
    }


def dedupe_renewals_by_year(renewals: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Mantiene una sola voce per anno, fondendo eventuali dati mancanti."""
    deduped: Dict[int, Dict[str, Any]] = {}
    for renewal in renewals:
        if not isinstance(renewal, dict):
            continue
        year_value = renewal.get("year")
        try:
            year = int(year_value)
        except (TypeError, ValueError):
            year = parse_membership_year(
                renewal.get("start_date"),
                renewal.get("end_date"),
            )
        if not year:
            continue

        if year not in deduped:
            deduped[year] = {**renewal, "year": year}
            continue

        current = deduped[year]
        # Se arrivano due record per lo stesso anno, conserviamo il più completo.
        if not current.get("purchase_id") and renewal.get("purchase_id"):
            current["purchase_id"] = renewal.get("purchase_id")
        if current.get("fee") is None and renewal.get("fee") is not None:
            current["fee"] = renewal.get("fee")
        if not current.get("start_date") and renewal.get("start_date"):
            current["start_date"] = renewal.get("start_date")
        if not current.get("end_date") and renewal.get("end_date"):
            current["end_date"] = renewal.get("end_date")

    return [deduped[year] for year in sorted(deduped)]


def membership_years_from_renewals(
    renewals: Iterable[Dict[str, Any]],
    *,
    fallback_start_date: Optional[str] = None,
    fallback_end_date: Optional[str] = None,
) -> List[int]:
    """Deriva l'indice interrogabile degli anni validi a partire dalla cronologia rinnovi."""
    years = {
        int(item["year"])
        for item in dedupe_renewals_by_year(renewals)
        if item.get("year") is not None
    }
    if not years:
        fallback_year = parse_membership_year(fallback_start_date, fallback_end_date)
        if fallback_year:
            years.add(fallback_year)
    return sorted(years)


def membership_matches_year(membership: Membership, year: int) -> bool:
    """Verifica l'appartenenza annuale usando solo l'indice canonico membership_years."""
    try:
        target_year = int(year)
    except (TypeError, ValueError):
        return False

    for value in membership.membership_years or []:
        try:
            if int(value) == target_year:
                return True
        except (TypeError, ValueError):
            continue
    return False


def is_membership_active(membership: Membership, year: Optional[int] = None) -> bool:
    """Current-year entitlement is required; an invalid flag always vetoes it."""
    year = datetime.now(timezone.utc).year if year is None else year
    return membership.subscription_valid is True and membership_matches_year(membership, year)


def is_membership_renewable(membership: Membership, now: Optional[datetime] = None) -> bool:
    """Una membership è rinnovabile solo se non copre già l'anno corrente."""
    now = now or datetime.now(timezone.utc)
    current_year = now.year

    if membership.membership_years and current_year in membership.membership_years:
        return False

    membership_year = parse_membership_year(membership.start_date, membership.end_date)
    if membership_year is None:
        return False
    return membership_year < current_year


MERGE_CHOICE_FIELDS = ('name', 'surname', 'email', 'phone', 'birthdate')


def _email_lock(source: Membership, target: Membership) -> Optional[str]:
    """L'account si collega per email: con un solo account l'email finale e' quella di quel lato."""
    if source.uid and not target.uid:
        return 'source'
    if target.uid:
        # Solo il target, oppure lo stesso account su entrambi: l'email del target e' quella di oggi.
        return 'target'
    return None


def merge_preview(source: Membership, target: Membership) -> Dict[str, Any]:
    """Dati mostrati dal pannello prima di unire due soci."""
    def view(member: Membership) -> Dict[str, Any]:
        return {field: getattr(member, field) for field in MERGE_CHOICE_FIELDS}
    return {
        'source': view(source),
        'target': view(target),
        'email_locked': _email_lock(source, target),
        'blocked': bool(source.uid and target.uid and source.uid != target.uid),
    }


def combine_membership_models(source: Membership, target: Membership,
                              choices: Optional[Dict[str, str]] = None) -> Membership:
    """Compose a survivor; storage keeps the original source in the operation log.

    `choices` maps a field of MERGE_CHOICE_FIELDS to "source" or "target"; never a new value.
    """
    from copy import deepcopy
    from errors.service_errors import ValidationError
    choices = choices or {}
    for field, side in choices.items():
        if field not in MERGE_CHOICE_FIELDS or side not in ('source', 'target'):
            raise ValidationError('Scelta non valida per il merge')
    lock = _email_lock(source, target)
    if lock and choices.get('email', lock) != lock:
        raise ValidationError("L'email è vincolata all'account della tessera")
    merged = deepcopy(target)
    for field in ('name', 'surname', 'email', 'phone', 'birthdate', 'start_date', 'end_date',
                  'membership_type', 'purchase_id'):
        setattr(merged, field, getattr(target, field) or getattr(source, field))
    for field in MERGE_CHOICE_FIELDS:
        side = choices.get(field) or (lock if field == 'email' else None)
        if side:
            chosen, other = (source, target) if side == 'source' else (target, source)
            setattr(merged, field, getattr(chosen, field) or getattr(other, field))
    merged.subscription_valid = bool(target.subscription_valid or source.subscription_valid)
    merged.membership_sent = bool(target.membership_sent or source.membership_sent)
    merged.membership_fee = target.membership_fee if target.membership_fee is not None else source.membership_fee
    merged.purchases = sorted({value for value in [*(source.purchases or []), *(target.purchases or []),
                              source.purchase_id, target.purchase_id] if value})
    merged.attended_events = sorted(set((source.attended_events or []) + (target.attended_events or [])))
    merged.renewals = dedupe_renewals_by_year([*(target.renewals or []), *(source.renewals or [])])
    years = membership_years_from_renewals(merged.renewals, fallback_start_date=merged.start_date,
                                          fallback_end_date=merged.end_date)
    for value in [*(source.membership_years or []), *(target.membership_years or [])]:
        try:
            years.append(int(value))
        except (TypeError, ValueError):
            continue
    merged.membership_years = sorted(set(years))
    # L'account resta alla tessera che sopravvive; l'email segue l'account (vedi _email_lock).
    merged.uid = target.uid or source.uid
    # Il pass del target resta valido (il suo codice a barre e' l'id): il wallet lo aggiorna, non lo ricrea.
    merged.wallet_pass_id = target.wallet_pass_id
    merged.wallet_url = target.wallet_url
    return merged
