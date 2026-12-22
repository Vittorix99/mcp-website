import datetime
import logging
import re
from datetime import datetime as dt
from typing import Any, Dict, Optional, Union
from zoneinfo import ZoneInfo

from domain.age_rules import calendar_age
from domain.event_rules import is_event_finished
from models import Event, EventPurchaseAccessType

# RFC-5322 semplificata (pragmatica): valida local-part comune e dominio con almeno un dot.
EMAIL_REGEX = re.compile(
    r"^(?!\.)[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+(?<!\.)@"
    r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?"
    r"(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$"
)


def _age_from_canonical_birthdate(birthdate_str):
    try:
        birthdate = datetime.datetime.strptime(birthdate_str, "%d-%m-%Y").date()
    except (TypeError, ValueError):
        return None
    today = datetime.datetime.now(ZoneInfo('Europe/Rome')).date()
    return calendar_age(birthdate, today)


def is_minor(birthdate_str):
    """Restituisce True se la persona è minorenne. Accetta formato 'gg-mm-aaaa'."""
    age = _age_from_canonical_birthdate(birthdate_str)
    # In caso di parsing fallito, consideriamo minorenne per sicurezza
    return age is None or age < 18


def is_Under_21(birthdate_str):
    """Restituisce True sotto i 21 anni compiuti. Accetta formato 'gg-mm-aaaa'."""
    age = _age_from_canonical_birthdate(birthdate_str)
    # In caso di parsing fallito, consideriamo minorenne per sicurezza
    return age is None or age < 21


def calculate_end_of_year(date_input):
    """
    Riceve una data come stringa ISO o datetime.
    Restituisce la fine dell'anno nel formato "gg-mm-aaaa" oppure None se errore.
    """
    try:
        if isinstance(date_input, dt):
            resolved = date_input
        elif isinstance(date_input, str):
            resolved = dt.fromisoformat(date_input.replace("Z", ""))
        else:
            raise ValueError("Unsupported date input type")

        return f"31-12-{resolved.year}"
    except Exception:
        logging.exception("Failed to calculate end of year")
        return None


def calculate_end_of_year_membership(date_input):
    """
    Calcola la fine dell’anno dato un datetime o stringa ISO. Output: '31-12-YYYY'.
    """
    try:
        if isinstance(date_input, str):
            date_input = dt.fromisoformat(date_input.replace("Z", ""))
        elif not isinstance(date_input, dt):
            raise TypeError("Expected a datetime or ISO string.")

        return f"31-12-{date_input.year}"
    except Exception as e:
        import logging
        logging.exception("Failed to calculate end of year")
        return None
    except Exception as e:
        import logging
        logging.exception("Failed to calculate end of year")
        return None


def to_iso8601_datetime(value: Optional[str]) -> Optional[str]:
    """
    Normalizza una data in ISO 8601 completo con timezone.
    Accetta:
    - ISO 8601 (es: 2026-12-31T23:59:59Z)
    - formato legacy gg-mm-aaaa (es: 31-12-2026)
    - formato yyyy-mm-dd
    """
    if value is None:
        return None

    raw = str(value).strip()
    if not raw:
        return None

    try:
        parsed = dt.fromisoformat(raw.replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=datetime.timezone.utc)
        return parsed.isoformat(timespec="seconds")
    except ValueError:
        pass

    for fmt in ("%d-%m-%Y", "%Y-%m-%d"):
        try:
            parsed = datetime.datetime.strptime(raw, fmt).replace(
                hour=23,
                minute=59,
                second=59,
                tzinfo=datetime.timezone.utc,
            )
            return parsed.isoformat(timespec="seconds")
        except ValueError:
            continue

    logging.warning("Invalid date time format: %s", raw)
    return None


def sanitize_event(event: dict) -> dict:
    """Rimuove i campi admin-only da un dizionario evento"""
    hidden_fields = ['participantsCount', 'maxParticipants', 'createdBy', 'updatedBy', 'location']
    return {k: v for k, v in event.items() if k not in hidden_fields}


def is_valid_email(email: str) -> bool:
    return validate_email_format(email)


def validate_email_format(email: str) -> bool:
    if not email:
        return False
    return bool(EMAIL_REGEX.match(str(email).strip().lower()))


# Common mailbox providers: real TLDs, and the misspellings of the provider name seen in practice.
_PROVIDER_TLDS = {
    "gmail": ("com",), "hotmail": ("com", "it"), "outlook": ("com", "it"), "yahoo": ("com", "it"),
    "icloud": ("com",), "libero": ("it",), "virgilio": ("it",), "live": ("it", "com"),
    "tiscali": ("it",), "alice": ("it",), "fastwebnet": ("it",),
}
_PROVIDER_TYPOS = {
    "gmail": ("gmial", "gmal", "gmai", "gamil", "gmaill", "gnail", "gmeil"),
    "hotmail": ("hotmial", "hotmal", "homail", "hotmai", "hotmaill", "hotnail"),
    "outlook": ("outlok", "outloock", "outllok", "outlock"),
    "yahoo": ("yaho", "yahooo", "yhoo", "yahou"),
    "icloud": ("iclod", "icoud", "iclould", "icluod"),
    "libero": ("libro", "liberro", "lebero"),
    "virgilio": ("virgillio", "virgilo"),
    "tiscali": ("tiscalli", "tisacli"),
}
_TLD_TYPOS = {"con": "com", "cmo": "com", "vom": "com", "coom": "com", "comm": "com", "ocm": "com",
              "itt": "it", "ir": "it", "ot": "it", "iy": "it"}


def suggest_email_fix(email: str) -> Optional[str]:
    """Return the corrected address when its domain is a known misspelling of a common provider, else None.

    Only listed misspellings are flagged, so a real but unusual domain is never rejected.
    """
    value = str(email or "").strip().lower()
    local, sep, domain = value.partition("@")
    labels = domain.split(".")
    if not sep or not local or len(labels) != 2:
        return None
    base, tld = labels
    provider = next((p for p, typos in _PROVIDER_TYPOS.items() if base == p or base in typos), None)
    if provider is None and base in _PROVIDER_TLDS:
        provider = base
    if provider is None:
        return None
    tlds = _PROVIDER_TLDS[provider]
    fixed_tld = _TLD_TYPOS.get(tld, tld)
    if fixed_tld not in tlds and tld in _TLD_TYPOS:
        fixed_tld = tlds[0]
    fixed = f"{local}@{provider}.{fixed_tld}"
    return fixed if fixed != value else None


def ensure_event_is_active(event_data: Union[Event, Dict[str, Any]]):
    """
    Blocca gli acquisti per eventi sold_out, coming_soon o terminati.
    La chiusura temporale avviene all'end_time; se non è parsabile, 12h dopo lo start_time.
    """
    if isinstance(event_data, Event):
        status = event_data.status.value if event_data.status else "active"
        event_model = event_data
    else:
        if not event_data:
            raise ValueError("Invalid or inactive event")
        status = str(event_data.get("status") or "active")
        event_model = build_event_from_data(event_data)

    if status == "ended":
        raise ValueError("Evento terminato: acquisti non consentiti")
    if status in ("sold_out", "coming_soon"):
        raise ValueError("Evento non disponibile: acquisti non consentiti")
    if is_event_finished(event_model):
        raise ValueError("Evento terminato: acquisti non consentiti")


def map_purchase_mode(value: Optional[str]) -> EventPurchaseAccessType:
    if not value:
        return EventPurchaseAccessType.PUBLIC

    normalized = str(value).strip()
    cleaned = normalized.replace("-", "_").replace(" ", "_").upper()
    for candidate in (cleaned, normalized.upper()):
        try:
            return EventPurchaseAccessType(candidate)
        except ValueError:
            continue
    return EventPurchaseAccessType.PUBLIC


def build_event_from_data(data: Optional[Dict[str, Any]], doc_id: Optional[str] = None) -> Event:
    payload = data or {}
    event = Event.from_firestore(payload, doc_id)
    event.purchase_mode = map_purchase_mode(event.purchase_mode.value if event.purchase_mode else None)
    return event


def normalize_email(value: str) -> str:
    """Normalizza un indirizzo email rimuovendo spazi e forzando il lowercase."""
    if not value:
        return ""
    return str(value).strip().lower().replace(" ", "")


def normalize_phone(value: str) -> str:
    """Normalizza un numero di telefono eliminando spazi e prefissi non numerici."""
    if not value:
        return ""
    s = str(value).strip().replace(" ", "")
    return re.sub(r"^[A-Za-z]+", "", s)


def phone_comparison_key(value: str) -> str:
    """Compare Italian numbers in national form, preserving foreign prefixes."""
    compact = normalize_phone(re.sub(r"\s+", "", str(value or "")))
    if re.fullmatch(r"\+39[0-9]+", compact):
        return compact[3:]
    return compact


def phone_lookup_values(value: str) -> tuple[str, ...]:
    """Query existing records with either stored format, preferring the exact value."""
    key = phone_comparison_key(value)
    if not key:
        return ()
    variants = [value, key]
    if re.fullmatch(r"[0-9]+", key):
        variants.append(f"+39{key}")
    return tuple(dict.fromkeys(variants))
