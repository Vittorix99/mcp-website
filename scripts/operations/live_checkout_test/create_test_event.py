"""Creates ONE temporary production test event (price 0.30, max 1 participant). Prints its id and slug."""
import json, sys
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from google.cloud import firestore

PROJECT = 'mcp-website-2a1ad'
db = firestore.Client(project=PROJECT)
tomorrow = (datetime.now(ZoneInfo('Europe/Rome')) + timedelta(days=1)).strftime('%d-%m-%Y')
ref = db.collection('events').document()
doc = dict(title='TEST - do not buy', slug='test-checkout-do-not-buy', date=tomorrow, startTime='23:00', endTime='23:59',
    locationHint='TEST', locationLabel=None, price=0.3, fee=0.0, maxParticipants=1, status='active', type='PUBLIC',
    allowDuplicates=False, over21Only=False, onlyFemales=False, participantsCount=0, lineup=[], note='TEST CHECKOUT, temporary event',
    image='', photoPath='', externalLink=None, createdAt=firestore.SERVER_TIMESTAMP, createdBy='live-checkout-test',
    updatedAt=firestore.SERVER_TIMESTAMP, updatedBy='live-checkout-test')
assert not list(db.collection('events').where('slug', '==', doc['slug']).limit(1).stream()), 'a test event already exists'
ref.set(doc)
print(json.dumps({'event_id': ref.id, 'slug': doc['slug'], 'date': tomorrow}))
