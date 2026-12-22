"""Received participant payments outside the website, without purchase duplication."""
from decimal import Decimal, InvalidOperation

_MANUAL_METHODS = {'cash', 'iban', 'private_paypal'}


def _payment_method(participant):
    method = getattr(participant, 'payment_method', None)
    return getattr(method, 'value', method)


def _unlinked_paid_amount(participant):
    link = getattr(participant, 'purchase_id', None)
    if link is not None and link != '':
        return Decimal('0.00')
    try:
        amount = Decimal(str(getattr(participant, 'price', None)))
        if amount.is_finite() and amount > 0 and amount == amount.quantize(Decimal('.01')):
            return amount
    except InvalidOperation:
        pass
    return Decimal('0.00')


def cash_paid_participants(participants):
    return [person for person in participants if _payment_method(person) == 'cash' and _unlinked_paid_amount(person)]


def manual_received_total(participants) -> float:
    total = Decimal('0.00')
    for participant in participants:
        method = _payment_method(participant)
        if isinstance(method, str) and method in _MANUAL_METHODS:
            total += _unlinked_paid_amount(participant)
    return float(total)
