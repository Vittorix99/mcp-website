#!/usr/bin/env python3
"""Open, close or inspect the STAGING mail window. Owner-operated; staging sends no mail while it is closed.

    .venv/bin/python scripts/staging/mail_window.py status
    .venv/bin/python scripts/staging/mail_window.py open [--minutes 120]
    .venv/bin/python scripts/staging/mail_window.py close

Uses the signed-in gcloud account. Opening or closing never resets the daily counter.
"""
import argparse
from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'mcp-backend/functions'))
from config import staging_mail  # noqa: E402

PROJECT = 'mcp-website-dev-39539'
MAX_MINUTES = int(staging_mail.MAX_WINDOW.total_seconds() // 60)


def describe(state, now):
    reason = staging_mail.refusal(state, now)
    sent = staging_mail.sent_today(state, now)
    window = (state or {}).get('open_until')
    if reason in (None, 'daily mail limit reached'):
        head = f'OPEN until {window.astimezone(timezone.utc):%H:%M} UTC'
    else:
        head = f'CLOSED ({reason})'
    return f'Staging mail: {head}. Sent today (UTC): {sent}/{staging_mail.DAILY_LIMIT}.'


def apply(action, document, now, minutes=MAX_MINUTES):
    """`document` is the Firestore reference of the window; `merge` keeps the daily counter."""
    if action == 'open':
        if not 0 < minutes <= MAX_MINUTES:
            raise ValueError(f'Minutes must be between 1 and {MAX_MINUTES}')
        document.set({'open_until': now + timedelta(minutes=minutes)}, merge=True)
    elif action == 'close':
        document.set({'open_until': now}, merge=True)
    elif action != 'status':
        raise ValueError('Unknown action')
    return describe(document.get().to_dict(), now)


def staging_document(env):
    if env.get('FIRESTORE_EMULATOR_HOST'):
        raise ValueError('Emulator host must not be set')
    from google.cloud import firestore
    from google.oauth2.credentials import Credentials
    token = subprocess.run(['gcloud', 'auth', 'print-access-token'], capture_output=True, text=True, check=True).stdout
    client = firestore.Client(project=PROJECT, credentials=Credentials(token.strip()))
    return client.collection(staging_mail.COLLECTION).document(staging_mail.DOCUMENT)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('action', choices=['status', 'open', 'close'])
    parser.add_argument('--minutes', type=int, default=MAX_MINUTES)
    args = parser.parse_args(argv)
    try:
        if not 0 < args.minutes <= MAX_MINUTES:
            raise ValueError(f'Minutes must be between 1 and {MAX_MINUTES}')
        print(apply(args.action, staging_document(os.environ), datetime.now(timezone.utc), args.minutes))
    except Exception as error:
        # Library errors may carry request details; only the type and our own messages are shown.
        detail = str(error) if isinstance(error, ValueError) else type(error).__name__
        print(f'Staging mail window not changed or not readable: {detail}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
