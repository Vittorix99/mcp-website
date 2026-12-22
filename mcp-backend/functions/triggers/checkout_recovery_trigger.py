"""Retryable outbox dispatch and IAM-protected delayed checkout verification."""
import logging
import os

from firebase_functions import firestore_fn, https_fn

from config.firebase_config import region
from config.function_secrets import secrets_for_function
from config.runtime_settings import get_runtime_policy
from errors.service_errors import ConflictError, ExternalServiceError, NotFoundError
from services.payments.checkout_recovery_tasks import CHECK_DELAYS, ORDER_ID, enqueue_recovery_checks
from services.payments.event_order_recovery_service import EventOrderRecoveryService


logger = logging.getLogger(__name__)


@firestore_fn.on_document_created(document='checkout_recovery_requests/{orderId}', region=region)
def enqueue_checkout_recovery(event: firestore_fn.Event):
    settings = get_runtime_policy()
    if settings.environment.value in {'local', 'test'}:
        return
    order_id = event.params['orderId']
    data = (event.data.to_dict() or {}) if event.data else {}
    if data.get('orderId') != order_id:
        logger.error('checkout_recovery_invalid_request')
        return
    enqueue_recovery_checks(settings.firebase.project_id, region,
                            os.environ.get('MCP_CHECKOUT_TASK_URL', ''), order_id, data.get('captureStartedAt'))


# firebase-functions 0.5.0 sets Firestore retry to false and exposes no decorator option.
# The pinned CLI reads this manifest field when it configures Eventarc.
enqueue_checkout_recovery.__firebase_endpoint__.eventTrigger['retry'] = True


@https_fn.on_request(
    region=region,
    invoker=[f'checkout-task-invoker@{get_runtime_policy().firebase.project_id}.iam.gserviceaccount.com'],
    secrets=secrets_for_function('check_interrupted_checkout'),
)
def check_interrupted_checkout(request: https_fn.Request):
    if request.method != 'POST':
        return '', 405
    data = request.get_json(silent=True)
    order_id = data.get('orderId') if isinstance(data, dict) else None
    index = data.get('check') if isinstance(data, dict) else None
    if not isinstance(order_id, str) or not ORDER_ID.fullmatch(order_id) or type(index) is not int or not 0 <= index < len(CHECK_DELAYS):
        return '', 400
    try:
        result = EventOrderRecoveryService().verify_interrupted_checkout(order_id)
    except ExternalServiceError:
        # Keep the queue retry policy for transient provider errors.
        if index == len(CHECK_DELAYS) - 1:
            logger.warning('checkout_recovery_provider_unavailable order=%s', order_id)
        return '', 503
    except (ConflictError, NotFoundError):
        result = 'manual'
    if result == 'not_due':
        return '', 503
    if result in {'uncertain', 'manual', 'manual_paid'} and index == len(CHECK_DELAYS) - 1:
        logger.warning('checkout_recovery_requires_review order=%s outcome=%s', order_id, result)
    return '', 204
