from datetime import datetime, timezone
from typing import Optional

from google.cloud import firestore

from config.firebase_config import db
from config.staging_mail import COLLECTION, DOCUMENT, refusal, sent_today


def claim_staging_mail(now: Optional[datetime] = None) -> Optional[str]:
    """Count one mail against the open window, atomically. Returns the refusal reason, or None once counted."""
    ref = db.collection(COLLECTION).document(DOCUMENT)

    @firestore.transactional
    def claim(transaction):
        moment = now or datetime.now(timezone.utc)
        state = ref.get(transaction=transaction).to_dict()
        reason = refusal(state, moment)
        if reason is None:
            transaction.update(ref, {"day": moment.date().isoformat(), "sent": sent_today(state, moment) + 1})
        return reason

    return claim(db.transaction())
