"""The staging mail counter on a real transaction: closed by default and never past the daily limit."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from config import staging_mail
from config.firebase_config import db
from repositories.staging_mail_repository import claim_staging_mail


def window():
    return db.collection(staging_mail.COLLECTION).document(staging_mail.DOCUMENT)


def test_no_window_means_no_mail(isolated_emulator):
    assert claim_staging_mail() == 'mail window closed'
    assert not window().get().exists


def test_daily_limit_resets_on_the_next_day(isolated_emulator):
    now = datetime(2026, 11, 29, 23, 0, tzinfo=timezone.utc)
    window().set({'open_until': now + timedelta(hours=1, minutes=30)})
    results = [claim_staging_mail(now) for _ in range(staging_mail.DAILY_LIMIT + 1)]
    assert results == [None] * staging_mail.DAILY_LIMIT + ['daily mail limit reached']
    assert window().get().to_dict()['sent'] == staging_mail.DAILY_LIMIT

    assert claim_staging_mail(now + timedelta(hours=1, minutes=1)) is None
    state = window().get().to_dict()
    assert (state['day'], state['sent']) == ('2026-11-30', 1)


def test_concurrent_senders_cannot_pass_the_limit(isolated_emulator):
    window().set({'open_until': datetime.now(timezone.utc) + timedelta(hours=1)})

    def claim(_):
        try:
            return claim_staging_mail() is None
        except Exception:
            return False  # The sender treats a failed claim as a refusal.

    with ThreadPoolExecutor(max_workers=8) as pool:
        granted = sum(pool.map(claim, range(25)))
    assert 0 < granted <= staging_mail.DAILY_LIMIT
    assert window().get().to_dict()['sent'] == granted
