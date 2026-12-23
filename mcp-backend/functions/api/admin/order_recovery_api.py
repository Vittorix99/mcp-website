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


@admin_endpoint(methods=('GET', 'POST'))
def recover_order_event(req):
    if req.method == 'GET':
        return _read_for_admin(req)
    try:
        dto = OrderCaptureDTO.model_validate(req.get_json(silent=True) or {})
        result = recovery_service.recover_order(dto.order_id)
        return jsonify(result.to_payload()), 200
    except PydanticValidationError as err:
        return handle_pydantic_error(err)
    except Exception as err:
        return handle_service_error(err)


def _read_for_admin(req):
    view = req.args.getlist('view')
    if view == ['active_orders']:
        order_ids = req.args.getlist('order_id')
        event_id = _read_identifier(req, 'event_id')
        if not event_id or (order_ids and (len(order_ids) != 1 or not IDENTIFIER.fullmatch(order_ids[0]))):
            return jsonify({'error': 'Identificativo evento o ordine non valido'}), 400
        read = list_active_orders if not order_ids else get_active_order_status
        args = (event_id, *order_ids)
    elif view == ['refund_preview']:
        purchase_id = _read_identifier(req, 'purchase_id')
        if not purchase_id:
            return jsonify({'error': 'Identificativo acquisto non valido'}), 400
        read = preview_paypal_refund
        args = (purchase_id,)
    else:
        return jsonify({'error': 'Vista ordini non valida'}), 400
    try:
        response = jsonify(read(*args))
        response.headers['Cache-Control'] = 'no-store'
        return response, 200
    except Exception as err:
        return handle_service_error(err)


def _read_identifier(req, key):
    values = req.args.getlist(key)
    if len(values) == 1 and IDENTIFIER.fullmatch(values[0]):
        return values[0]
