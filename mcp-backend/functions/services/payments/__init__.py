"""Load service exports on demand so purchase reads do not import checkout providers."""
from importlib import import_module

_EXPORT_MODULES = {
    "DiscountCodeAdminService": ".discount_code_admin_service",
    "DiscountCodeService": ".discount_code_service",
    "EventPaymentService": ".event_payment_service",
    "capture_order_event_service": ".event_payment_service",
    "create_order_event_service": ".event_payment_service",
    "PurchasesService": ".purchases_service",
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
