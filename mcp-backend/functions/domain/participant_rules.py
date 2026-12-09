import logging
import unicodedata
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Dict, List, Optional, Protocol, Set, Tuple, Union

from services.gender.gender_service import build_gender_lookup
from domain.membership_rules import is_membership_active, membership_matches_year
from errors.service_errors import ValidationError
from interfaces.repositories import MembershipRepositoryProtocol, ParticipantRepositoryProtocol
from models import Event, EventPurchaseAccessType, Membership
from repositories.membership_repository import MembershipRepository
from repositories.participant_repository import ParticipantRepository
from utils.events_utils import is_Under_21, is_minor, normalize_email, normalize_phone, suggest_email_fix


logger = logging.getLogger("ParticipantRules")
_GENDER_CACHE: Dict[str, Tuple[str, float]] = {}


class ParticipantLike(Protocol):
    name: str
    surname: str
    email: str
    phone: str
    birthdate: Optional[str]


@dataclass
class ParticipantCheckResult:
    errors: List[str] = field(default_factory=list)
    members: List[str] = field(default_factory=list)
    non_members: List[str] = field(default_factory=list)
    membership_docs: Dict[str, Membership] = field(default_factory=dict)

    @property
    def valid(self) -> bool:
        return len(self.errors) == 0


def _normalize_text(value: str) -> str:
    if not value:
        return ""
    s = str(value).strip().lower()
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    return " ".join(s.split())


def _get_gender_cached(name: str) -> Optional[Tuple[str, float]]:
    """Gender of the first name, or None when the service could not answer.

    An unknown name is a real answer ("N/A") and is cached. An outage is not: it is never cached, so one
    rate-limit hit cannot turn a name into "unknown" for the life of the instance.
    """
    key = (name or "").strip().split(" ")[0].lower()
    if not key:
        return ("N/A", 0.0)
    if key in _GENDER_CACHE:
        return _GENDER_CACHE[key]
    try:
        gender, prob = build_gender_lookup().lookup(key)
    except Exception:
        logger.warning("Gender service unavailable: the only-females check is skipped for this participant")
        return None
    _GENDER_CACHE[key] = (gender, round(prob, 2))
    return _GENDER_CACHE[key]


# Generic on purpose: it must not confirm to a stranger that a phone number belongs to a card.
CONTACT_PROBLEM = (
    "Non è possibile procedere con questi contatti. "
    "Se sei già socio usa l'email della tessera, altrimenti contattaci."
)


def assert_member_contacts_free(targets, membership_repository: MembershipRepositoryProtocol) -> None:
    """A card created or renewed by this order cannot take a phone that belongs to another card.

    Creating the card enforces this after the irreversible PayPal capture (membership_integrity), so checking
    only by email at checkout left customers charged with no ticket. A renewal keeps the phone already stored
    on the card, so it only matters when that phone is empty (prepare_renewal then copies the buyer's phone).
    """
    for person in targets or []:
        phone = normalize_phone(person.phone)
        if not phone:
            continue
        email = normalize_email(person.email)
        own = membership_repository.find_by_email(email) if email else None
        if own and own.phone:
            continue
        holder = membership_repository.find_by_phone(phone)
        if holder and (not own or holder.id != own.id):
            err = ValidationError("validation_error")
            err.details = [CONTACT_PROBLEM]
            raise err


ALREADY_MEMBER = "Risulti già tesserato: per acquistare questo biglietto usa l'email della tua tessera."
_CARD_MODES = (EventPurchaseAccessType.ONLY_MEMBERS, EventPurchaseAccessType.ONLY_ALREADY_REGISTERED_MEMBERS)


def _same_person_has_card(name, surname, birthdate, membership_repository) -> bool:
    """Same name, surname and birth date as an existing card: very likely the same member under another email."""
    wanted = (_normalize_text(name), _normalize_text(surname))
    if not all(wanted) or not birthdate:
        return False
    return any(
        (_normalize_text(member.name), _normalize_text(member.surname)) == wanted
        for member in membership_repository.list_by_birthdate(birthdate)
    )


def _is_valid_member(member: Membership, today: Optional[datetime] = None) -> bool:
    if today is None:
        today = datetime.now(timezone.utc)
    return is_membership_active(member, today.year)


def _resolve_event_flags(event: object) -> Tuple[bool, bool]:
    return (
        bool(getattr(event, "over21_only", False)),
        bool(getattr(event, "only_females", False)),
    )


def run_basic_checks(
    event_id: str,
    participants: List[ParticipantLike],
    event_data: Event,
    *,
    participant_repository: Optional[ParticipantRepositoryProtocol] = None,
    membership_repository: Optional[MembershipRepositoryProtocol] = None,
) -> ParticipantCheckResult:
    result = ParticipantCheckResult()
    today = datetime.now(timezone.utc)

    participant_repository = participant_repository or ParticipantRepository()
    membership_repository = membership_repository or MembershipRepository()

    over21_only, only_females = _resolve_event_flags(event_data)

    seen_emails: Set[str] = set()
    seen_phones: Set[str] = set()
    under21: List[str] = []
    non_females: List[str] = []

    for participant in participants:
        name = (participant.name or "").strip()
        surname = (participant.surname or "").strip()
        email = normalize_email(participant.email)
        phone = normalize_phone(participant.phone)
        birth = participant.birthdate

        if not email or not phone or not birth:
            if "Dati mancanti per alcuni partecipanti: email, telefono o data di nascita." not in result.errors:
                result.errors.append("Dati mancanti per alcuni partecipanti: email, telefono o data di nascita.")
            continue

        suggested = suggest_email_fix(email)
        if suggested:
            result.errors.append(f"L'email {email} sembra contenere un refuso: intendevi {suggested}?")

        if is_minor(birth) and "Uno o più partecipanti non sono maggiorenni." not in result.errors:
            result.errors.append("Uno o più partecipanti non sono maggiorenni.")

        if over21_only:
            try:
                if is_Under_21(birth):
                    under21.append(f"{name} {surname} <{email or phone}>")
            except Exception:
                under21.append(f"{name} {surname} <{email or phone}>")

        if email in seen_emails or phone in seen_phones:
            msg = "Uno o più partecipanti hanno già acquistato la partecipazione all'evento o presentano dati duplicati nel modulo."
            if msg not in result.errors:
                result.errors.append(msg)

        seen_emails.add(email)
        seen_phones.add(phone)

        if only_females:
            answer = _get_gender_cached(name)
            # No answer means the service is down: this check must never block a payment.
            if answer is not None and answer[0] != "female":
                non_females.append(f"{name} {surname} <{email or phone}>")

    if under21:
        result.errors.append(
            "Evento riservato ai maggiori di 21 anni: i seguenti partecipanti non rispettano il requisito: "
            + ", ".join(under21)
        )
    if only_females and non_females:
        result.errors.append("Non è possibile acquistare la partecipazione all'evento al momento")

    if seen_emails or seen_phones:
        already_registered = participant_repository.any_with_contacts(
            event_id,
            list(seen_emails),
            list(seen_phones),
        )
        if already_registered:
            msg = "Uno o più partecipanti hanno già acquistato la partecipazione all'evento o presentano dati duplicati nel modulo."
            if msg not in result.errors:
                result.errors.append(msg)

    identity_mismatches = []
    for participant in participants:
        name = (participant.name or "").strip()
        surname = (participant.surname or "").strip()
        email = normalize_email(participant.email)
        phone = normalize_phone(participant.phone)
        label = f"{name} {surname} <{email or phone or 'no-contact'}>".strip()

        has_contact = bool(email or phone)
        if not has_contact:
            result.non_members.append(f"{name} {surname} <contatti mancanti>")
            continue

        is_member = False
        member_model: Optional[Membership] = None
        if email:
            member_model = membership_repository.find_by_email(email)
            if (member_model and membership_matches_year(member_model, today.year)
                    and not is_membership_active(member_model, today.year)
                    and event_data.purchase_mode in (
                        EventPurchaseAccessType.ONLY_MEMBERS,
                        EventPurchaseAccessType.ONLY_ALREADY_REGISTERED_MEMBERS,
                    )):
                result.errors.append("Tessera non valida per l'anno già presente: contatta l'amministratore")
            if member_model and _is_valid_member(member_model, today):
                m_name_norm = _normalize_text(member_model.name)
                m_surname_norm = _normalize_text(member_model.surname)
                provided_n = _normalize_text(name)
                provided_s = _normalize_text(surname)
                if (m_name_norm and m_surname_norm) and (m_name_norm != provided_n or m_surname_norm != provided_s):
                    identity_mismatches.append(f"{name} {surname} <{email}>")
                else:
                    is_member = True
                    label = f"{member_model.name.strip()} {member_model.surname.strip()} <{email}>".strip()

        if (not member_model and event_data.purchase_mode in _CARD_MODES
                and _same_person_has_card(name, surname, participant.birthdate, membership_repository)
                and ALREADY_MEMBER not in result.errors):
            result.errors.append(ALREADY_MEMBER)

        if is_member and member_model:
            result.members.append(label)
            if email:
                result.membership_docs[email] = member_model
        else:
            result.non_members.append(label)

    if identity_mismatches:
        result.errors.append(
            "Alcuni partecipanti risultano già tesserati con la stessa email ma nome/cognome non coincidono: "
            + ", ".join(identity_mismatches)
        )

    return result
