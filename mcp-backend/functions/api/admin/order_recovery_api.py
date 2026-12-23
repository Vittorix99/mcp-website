from flask import jsonify
from pydantic import ValidationError as PydanticValidationError

from api.decorators import admin_endpoint
from dto.preorder import OrderCaptureDTO
from services.payments.admin_checkout_service import (
    IDENTIFIER, get_active_order_status, list_active_orders, preview_paypal_refund,
)
from services.payments.event_order_recovery_service import EventOrderRecoveryService
from utils.http_responses import handle_pydantic_error, handle_service_error


recovery_service = EventOrderRecoveryService()


@admin_endpoint(methods=('POST',))
def recover_order_event(req):
    try:
        dto = OrderCaptureDTO.model_validate(req.get_json(silent=True) or {})
        result = recovery_service.recover_order(dto.order_id)
        return jsonify(result.to_payload()), 200
    except PydanticValidationError as err:
        return handle_pydantic_error(err)
    except Exception as err:
        return handle_service_error(err)


@admin_endpoint(methods=('GET',))
def admin_list_active_orders(req):
    ids = req.args.getlist('order_id')
    if ids:
        if len(ids) != 1 or not IDENTIFIER.fullmatch(ids[0]):
            return jsonify({'error': 'Identificativo ordine non valido'}), 400
        return _read_for_admin(req, 'event_id', lambda event_id: get_active_order_status(event_id, ids[0]))
    return _read_for_admin(req, 'event_id', list_active_orders)


@admin_endpoint(methods=('GET',))
def admin_preview_paypal_refund(req):
    return _read_for_admin(req, 'purchase_id', preview_paypal_refund)


def _read_for_admin(req, key, read):
    values = req.args.getlist(key)
    if len(values) != 1 or not IDENTIFIER.fullmatch(values[0]):
        return jsonify({'error': 'Identificativo non valido'}), 400
    try:
        return jsonify(read(values[0])), 200
    except Exception as err:
        return handle_service_error(err)
