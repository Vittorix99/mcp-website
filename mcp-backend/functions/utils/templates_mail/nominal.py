"""Terms that every ticket and omaggio email states."""
from typing import Optional

from models import EventPurchaseAccessType
from utils.events_utils import map_purchase_mode

NOMINAL_NOTICE = "Questo è un invito nominale, valido solo per la persona registrata."
MEMBERS_ONLY_NOTICE = "Evento riservato ai soci dell’Associazione Music Connecting People ETS."


def is_members_only(purchase_mode: Optional[str]) -> bool:
    return map_purchase_mode(purchase_mode) in (
        EventPurchaseAccessType.ONLY_MEMBERS, EventPurchaseAccessType.ONLY_ALREADY_REGISTERED_MEMBERS)


def time_range(start_time: str, end_time: str) -> str:
    return " - ".join(filter(None, (start_time, end_time)))
