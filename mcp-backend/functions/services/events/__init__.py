"""Load service exports on demand so event reads do not import write providers."""
from importlib import import_module

_EXPORT_MODULES = {
    "DocumentsService": ".documents_service",
    "StoredDocument": ".documents_service",
    "EventsService": ".events_service",
    "LocationService": ".location_service",
    "ParticipantsService": ".participants_service",
    "TicketDocument": ".ticket_service",
    "TicketService": ".ticket_service",
}
__all__ = list(_EXPORT_MODULES)


def __getattr__(name):
    if name not in _EXPORT_MODULES:
        raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
    value = getattr(import_module(_EXPORT_MODULES[name], __name__), name)
    globals()[name] = value
    return value


def __dir__():
    return sorted(set(globals()) | set(__all__))
