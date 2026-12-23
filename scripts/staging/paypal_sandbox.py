"""Checkout proof against deployed staging, real PayPal Sandbox and staging Firestore."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
import base64
import os
import re
import sys
from time import monotonic, sleep
import uuid

import requests

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'deployment'))
import release

PROJECT = 'mcp-website-dev-39539'
API = f'https://us-central1-{PROJECT}.cloudfunctions.net'
SANDBOX = 'https://api-m.sandbox.paypal.com'
AMOUNT = {'currency_code': 'EUR', 'value': '22.90'}


class ProofError(Exception):
    """Only fixed diagnostic labels may reach public logs."""


def require(condition, label):
    if not condition:
        raise ProofError(label)


def request(method, url, expected, **kwargs):
    response = requests.request(method, url, allow_redirects=False, timeout=(10, 65), **kwargs)
    require(response.status_code in expected, f'{method} {url.split("/")[2]} HTTP {response.status_code}')
    return response.json()


def staging_identity(env):
    sha = env.get('GITHUB_SHA', '')
    require(env.get('RELEASE_ENVIRONMENT') == 'staging' and env.get('GITHUB_REF') == 'refs/heads/main'
            and env.get('GITHUB_REPOSITORY') == release.REPOSITORY and not env.get('FIRESTORE_EMULATOR_HOST')
            and re.fullmatch(release.SHA, sha) and release.command(['git', 'rev-parse', 'HEAD']).strip() == sha,
            'trusted staging revision required')
    backend, site = release.component_trees(sha)
    for component, tree in [('backend', backend), ('site', site)]:
        digest = env.get(component.upper() + '_DIGEST', '')
        require(re.fullmatch(release.DIGEST, digest), 'missing staging configuration identity')
        live = request('GET', release.HEALTH_URLS[component].format(project=PROJECT), {200})
        require(live.get('status') == 'ok' and live.get('environment') == 'staging'
                and live.get('configuration_digest') == digest
                and live.get('project_id') == PROJECT and live.get(component + '_tree') == tree,
                'staging component identity mismatch')


def sandbox_headers(client_id):
    import google.auth
    from google.auth.transport.requests import AuthorizedSession
    credentials, _ = google.auth.default(scopes=['https://www.googleapis.com/auth/cloud-platform'])
    url = f'https://secretmanager.googleapis.com/v1/projects/{PROJECT}/secrets/PAYPAL_CLIENT_SECRET/versions/latest:access'
    with AuthorizedSession(credentials) as session:
        secret = session.get(url, timeout=15, allow_redirects=False)
        require(secret.status_code == 200, 'sandbox secret unavailable')
        password = base64.b64decode(secret.json()['payload']['data'], validate=True).decode().strip()
    token = request('POST', SANDBOX + '/v1/oauth2/token', {200}, auth=(client_id, password),
                    data={'grant_type': 'client_credentials'})
    return {'Authorization': 'Bearer ' + token['access_token']}


def verify_capture(order, order_id, event_id, outcome):
    require(order.get('id') == order_id and order.get('intent') == 'CAPTURE', 'wrong PayPal order')
    units = order.get('purchase_units') or []
    require(len(units) == 1 and units[0].get('reference_id') == event_id, 'wrong purchase unit')
    payments = units[0].get('payments') or {}
    captures = payments.get('captures') or []
    require(len(captures) == 1 and not payments.get('refunds') and not payments.get('authorizations'),
            'expected a single PayPal capture')
    capture = captures[0]
    require(capture.get('status') == outcome and capture.get('id') and capture.get('amount') == AMOUNT,
            'unexpected capture status or amount')
    if outcome == 'COMPLETED':
        require(order.get('status') == 'COMPLETED' and capture.get('final_capture') is True, 'non-final capture')
    return capture['id']


def verify_records(order, hold, purchases, people, order_id, capture_id, email, outcome, purchase_id):
    require(hold.get('orderId') == order_id and hold.get('count') == 1, 'wrong reservation')
    if outcome == 'DECLINED':
        require(order.get('captured') is False and not order.get('purchase_id') and not purchases
                and not people and hold.get('state') == 'released', 'decline left a purchase, ticket or hold')
        return
    require(purchase_id and order.get('captured') is True and order.get('orderStatus') == 'COMPLETED'
            and order.get('purchase_id') == purchase_id and hold.get('state') == 'consumed'
            and hold.get('purchaseId') == purchase_id, 'checkout incomplete')
    require(len(purchases) == 1 and purchase_id in purchases and len(people) == 1, 'missing or duplicate records')
    purchase = purchases[purchase_id]
    require(purchase.get('order_id') == order_id and purchase.get('transaction_id') == capture_id
            and purchase.get('amount_total') == AMOUNT['value'] and purchase.get('currency') == 'EUR'
            and purchase.get('status') == purchase.get('capture_status') == 'COMPLETED'
            and purchase.get('participants_count') == 1, 'purchase mismatch')
    require(people[0].get('purchase_id') == purchase_id and people[0].get('email') == email, 'ticket mismatch')


def simulate_interrupted_decline(db, headers, url, order, hold, discount):
    """Use a real Sandbox decline and let the deployed dispatcher and worker release the fixture."""
    from google.cloud import firestore

    response = request('POST', url + '/capture', {201},
                       headers={**headers, 'PayPal-Request-Id': uuid.uuid4().hex}, json={})
    require(response.get('id') == order.id, 'wrong sandbox capture response')
    order_snapshot, hold_snapshot, discount_snapshot = order.get(), hold.get(), discount.get()
    order_data, hold_data = order_snapshot.to_dict(), hold_snapshot.to_dict()
    require(order_data.get('captured') is False and order_data.get('captureStarted') is False
            and hold_data.get('state') == 'reserved' and hold_data.get('orderId') == order.id,
            'sandbox fixture changed before delayed verification')
    event_id = order_data['eventId']
    verify_capture(request('GET', url, {200}, headers=headers), order.id, event_id, 'DECLINED')

    # Emulate interruption after capture. The order and its outbox enter the same Firestore commit.
    batch = db.batch()
    updates = [(order_snapshot, {'captureStarted': True, 'captureStartedAt': firestore.SERVER_TIMESTAMP}),
               (hold_snapshot, {'state': 'capturing'}),
               (discount_snapshot, {'reservations': {order.id: {
                   'token': uuid.uuid4().hex, 'state': 'capturing',
                   'expiresAt': datetime.now(timezone.utc) + timedelta(minutes=15)}}})]
    for snapshot, fields in updates:
        batch.update(snapshot.reference, fields, option=db.write_option(last_update_time=snapshot.update_time))
    batch.create(db.document('checkout_recovery_requests/' + order.id), {
        'orderId': order.id, 'eventId': event_id, 'capacityReservationId': hold.id,
        'discountCodeId': discount.id, 'captureStartedAt': firestore.SERVER_TIMESTAMP,
    })
    batch.commit()

    deadline = monotonic() + 300
    while monotonic() < deadline:
        if order.get().to_dict().get('orderStatus') == 'DECLINED':
            receipt = discount.collection('reservation_receipts').document(order.id).get().to_dict() or {}
            require(receipt.get('state') == 'released', 'worker did not close the discount reservation')
            return
        sleep(5)
    raise ProofError('delayed checkout verification did not finish in staging')


def scenario(db, headers, outcome, *, deferred=False):
    from google.cloud.firestore_v1 import FieldFilter
    now = datetime.now(timezone.utc)
    event_id = 'sandbox-' + uuid.uuid4().hex
    email = event_id + '@example.com'
    event = db.collection('events').document(event_id)
    discount = db.collection('discount_codes').document(event_id)
    code = event_id[-12:].upper()
    seed = db.batch()
    seed.create(discount, dict(event_id=event_id, code=code, discountType='PERCENTAGE', discountValue=50,
                               maxUses=1, usedCount=0, isActive=True))
    seed.create(event, dict(title='Sandbox checkout', slug=event_id, date=(now + timedelta(days=2)).strftime('%d-%m-%Y'),
                      status='active', type='PUBLIC', startTime='22:00', endTime='23:30', price=44, fee=0.90,
                      maxParticipants=1, participantsCount=0))
    seed.commit()
    try:
        person = dict(name='Prova', surname='Sandbox', birthdate='01-01-1990', email=email,
                      phone='+999' + str(uuid.uuid4().int % 10**10), newsletterConsent=False)
        payload = {'cart': [{'eventId': event_id, 'participants': [person], 'discountCode': code}]}
        created = request('POST', API + '/create_order_event', {201}, json=payload)
        order_id = created['id']
        require(re.fullmatch('[A-Z0-9]{10,32}', order_id), 'invalid sandbox order')
        url = SANDBOX + '/v2/checkout/orders/' + order_id
        order = db.collection('orders').document(order_id)
        stored = order.get().to_dict()
        require(stored['eventId'] == event_id and stored.get('discountCodeId') == discount.id
                and stored.get('total') == 22.90 and stored['participants'][0]['email'] == email,
                'order not owned by this run')
        # PayPal's published sandbox Visa and Expanded Checkout refusal trigger.
        card = {'number': '4012888888881881', 'expiry': f'{now.year + 3}-12', 'security_code': '123',
                'name': 'CCREJECT-REFUSED' if outcome == 'DECLINED' else 'Sandbox Buyer'}
        confirmed = request('POST', url + '/confirm-payment-source', {200, 201},
                            headers={**headers, 'PayPal-Request-Id': event_id},
                            json={'payment_source': {'card': card}})
        require(confirmed.get('id') == order_id and confirmed.get('status') == 'APPROVED',
                'sandbox card approval required before backend capture')
        capture = API + '/capture_order_event'
        body = {'order_id': order_id}
        purchase_id = None
        hold = db.document(f"event_capacity/{event_id}/reservations/{stored['capacityReservationId']}")
        if deferred:
            require(outcome == 'DECLINED', 'deferred fixture requires a refusal')
            simulate_interrupted_decline(db, headers, url, order, hold, discount)
        elif outcome == 'DECLINED':
            rejected = request('POST', capture, {400}, json=body)
            require(rejected.get('error') == 'payment_declined', 'missing payment_declined response')
        else:
            # Replay only the order ID, as after a lost client response.
            first = request('POST', capture, {200}, json=body)
            purchase_id = request('POST', capture, {200}, json=body).get('purchase_id')
            require(first.get('purchase_id') == purchase_id, 'replay changed receipt')
        capture_id = verify_capture(request('GET', url, {200}, headers=headers), order_id, event_id, outcome)
        purchases = db.collection('purchases').where(filter=FieldFilter('order_id', '==', order_id))
        participants = db.collection('participants').document(event_id).collection('participants_event')
        verify_records(order.get().to_dict(), hold.get().to_dict(),
                       {doc.id: doc.to_dict() for doc in purchases.stream()},
                       [doc.to_dict() for doc in participants.stream()], order_id, capture_id, email, outcome, purchase_id)
        usage = discount.get().to_dict()
        require(usage.get('reservations') == {} and usage.get('usedCount') == int(outcome == 'COMPLETED'),
                'discount still reserved or incorrect use count')
        print(f'Sandbox {outcome}: provider, order, reservation, purchase and participants verified', flush=True)
    finally:
        # Keep payment evidence and close only this synthetic event, including on partial failures.
        cleanup = db.batch()
        cleanup.update(event, {'status': 'ended'})
        cleanup.update(discount, {'isActive': False})
        cleanup.commit()


def main():
    from google.cloud import firestore
    staging_identity(os.environ)
    headers = sandbox_headers(os.environ['PAYPAL_CLIENT_ID'])
    db = firestore.Client(project=PROJECT)
    for outcome in ('DECLINED', 'COMPLETED'):
        scenario(db, headers, outcome)
    worker = os.environ.get('MCP_CHECKOUT_TASK_URL')
    if worker:
        require(re.fullmatch(r'https://check-interrupted-checkout-[a-z0-9-]+(?:\.[a-z0-9-]+)*\.run\.app', worker),
                'invalid private staging worker URL')
        public = requests.post(worker, json={'orderId': 'SANDBOX-NOT-AN-ORDER', 'check': 0},
                               allow_redirects=False, timeout=(10, 15))
        require(public.status_code in {401, 403}, 'checkout worker accepts unauthenticated traffic')
        scenario(db, headers, 'DECLINED', deferred=True)
    staging_identity(os.environ)


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print('Sandbox checkout failed:', str(error) if isinstance(error, ProofError) else type(error).__name__,
              file=sys.stderr)
        sys.exit(1)
