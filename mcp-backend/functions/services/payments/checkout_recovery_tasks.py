"""One set of authenticated, deterministic Cloud Tasks for each capture attempt."""
import base64
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
import re

import google.auth
from google.auth.transport.requests import AuthorizedSession


CHECK_DELAYS = (120, 300, 600, 900)
QUEUE_NAME = 'checkout-recovery'
TARGET_HOST = re.compile(r'https://check-interrupted-checkout-[a-z0-9-]+(?:\.[a-z0-9-]+)*\.run\.app')
ORDER_ID = re.compile(r'[A-Za-z0-9-]{1,64}')


def enqueue_recovery_checks(project, region, target_url, order_id, started):
    if (not TARGET_HOST.fullmatch(target_url) or not ORDER_ID.fullmatch(order_id)
            or not isinstance(started, datetime) or started.tzinfo is None):
        raise ValueError('Invalid checkout recovery delivery configuration')
    name = f'projects/{project}/locations/{region}/queues/{QUEUE_NAME}'
    endpoint = 'https://cloudtasks.googleapis.com/v2/' + name + '/tasks'
    credentials, _ = google.auth.default(scopes=['https://www.googleapis.com/auth/cloud-platform'])
    order_key = sha256(order_id.encode()).hexdigest()
    with AuthorizedSession(credentials) as session:
        for index, seconds in enumerate(CHECK_DELAYS):
            body = json.dumps({'orderId': order_id, 'check': index}).encode()
            scheduled = (started + timedelta(seconds=seconds)).astimezone(timezone.utc)
            response = session.post(endpoint, json={'task': {
                'name': f'{name}/tasks/{order_key}-{index}',
                'scheduleTime': scheduled.isoformat().replace('+00:00', 'Z'),
                'httpRequest': {
                    'httpMethod': 'POST',
                    'url': target_url,
                    'headers': {'Content-Type': 'application/json'},
                    'body': base64.b64encode(body).decode(),
                    'oidcToken': {
                        'serviceAccountEmail': f'checkout-task-invoker@{project}.iam.gserviceaccount.com',
                        'audience': target_url,
                    },
                },
            }}, timeout=15, allow_redirects=False)
            # Firestore may redeliver the creation event after only some tasks were queued.
            if response.status_code not in (200, 201, 409):
                raise RuntimeError(f'Cloud Tasks enqueue failed (HTTP {response.status_code})')
