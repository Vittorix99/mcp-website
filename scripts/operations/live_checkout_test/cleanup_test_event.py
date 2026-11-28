"""Removes everything that belongs to the temporary test event. Dry run by default (lists only).
  --apply --confirm-id <event id>   saves a backup file first, then deletes exactly the listed documents."""
import argparse, json, sys
from datetime import datetime
from pathlib import Path
from google.cloud import firestore

p = argparse.ArgumentParser()
p.add_argument('event_id'); p.add_argument('--apply', action='store_true'); p.add_argument('--confirm-id')
a = p.parse_args()
db = firestore.Client(project='mcp-website-2a1ad')
eid = a.event_id
ev = db.collection('events').document(eid).get()
assert ev.exists and ev.to_dict().get('slug') == 'test-checkout-do-not-buy' and ev.to_dict().get('createdBy') == 'live-checkout-test', 'not the test event: refusing'
refs = {ev.reference.path: ev.reference}
def add(stream):
    for d in stream: refs[d.reference.path] = d.reference
add(db.collection('participants').document(eid).collection('participants_event').stream())
add(db.collection('purchases').where('event_id', '==', eid).stream())
add(db.collection('orders').where('eventId', '==', eid).stream())
add(db.collection('analytics_jobs').where('target_event_id', '==', eid).stream())
add(db.collection('scan_tokens').where('event_id', '==', eid).stream())
add(db.collection('entrance_scans').where('event_id', '==', eid).stream())
add(db.collection('event_capacity').document(eid).collection('reservations').stream())
add(db.collection('entrance_scans').document(eid).collection('scans').stream())
for col in ('analytics_event', 'event_guides', 'event_locations', 'event_capacity'):
    d = db.collection(col).document(eid).get()
    if d.exists: refs[d.reference.path] = d.reference
for path in list(refs):
    if path.startswith(f'participants/{eid}/participants_event/'):
        job = refs[path].get().to_dict().get('location_job_id')
        if job:
            d = db.collection('location_jobs').document(job).get()
            if d.exists: refs[d.reference.path] = d.reference
by_col = {}
for path in refs: by_col.setdefault(path.split('/')[0], []).append(path)
print('documents belonging to the test event:'); [print(f'  {c}: {len(v)}') for c, v in sorted(by_col.items())]
if not a.apply:
    print('DRY RUN: nothing deleted.'); sys.exit(0)
assert a.confirm_id == eid, '--confirm-id must equal the event id'
backup = Path.home() / f'live-test-backup-{eid}-{datetime.now().strftime("%Y%m%d-%H%M%S")}.json'
backup.write_text(json.dumps({p: r.get().to_dict() for p, r in refs.items()}, default=str, indent=1)); backup.chmod(0o600)
print('backup written:', backup)
batch = db.batch()
for r in refs.values(): batch.delete(r)
batch.commit()
left = [p for p, r in refs.items() if r.get().exists]
print('deleted', len(refs), 'documents; still present:', len(left))
