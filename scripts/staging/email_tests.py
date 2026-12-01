#!/usr/bin/env python3
"""Prove that the STAGING Firestore triggers send the member card, ticket and location emails.

    .venv/bin/python scripts/staging/email_tests.py run            send, check the outcomes, clean up
    .venv/bin/python scripts/staging/email_tests.py window         only open the mail window for manual checks
    .venv/bin/python scripts/staging/email_tests.py set-recipient  store the test mailbox (standard input), once

Staging only; the pipeline runs it with its own identity. `run` deletes only what it created. The test mailbox is read
from `staging_controls/email_test` (run logs are public: it is never a workflow variable and never printed) and must
also be in MAIL_ALLOWED_RECIPIENTS. Passing means the triggers recorded three accepted mails; inbox arrival is not read.
"""
import argparse
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import time
from urllib.parse import quote, unquote

sys.path.insert(0, str(Path(__file__).resolve().parent))
import mail_window  # noqa: E402  (also exposes the functions package for config.staging_mail)
from config import staging_mail  # noqa: E402

PROJECT = mail_window.PROJECT
BUCKET = PROJECT + '.firebasestorage.app'
MAILS = 3
WINDOW_MINUTES = 15
STEP_SECONDS = 240
QUIET_SECONDS = 30
SETTLE_SECONDS = 300
POLL_SECONDS = 5
# Synthetic person: the PDF path is derived from these two names.
NAME, SURNAME = 'Prova', 'Email'
RETRY = ('Do not use "Re-run jobs": a second attempt cannot be rolled back. '
         'Start a new "Release main" run by hand and choose email_tests.')
SIGNALS = (signal.SIGINT, signal.SIGTERM)


class Failure(ValueError):
    """A message of ours, safe to print in public logs."""


def describe(error):
    # Library errors may carry request details, including the recipient.
    return str(error) if isinstance(error, Failure) else type(error).__name__


def recipient_of(db):
    state = db.collection(staging_mail.COLLECTION).document('email_test').get().to_dict() or {}
    value = state.get('recipient')
    if not is_address(value):
        raise Failure('no test recipient stored: run `set-recipient` first')
    return value.strip().lower()


def is_address(value):
    return isinstance(value, str) and bool(re.fullmatch(r'[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+', value.strip()))


@contextmanager
def uninterrupted():
    """A cancelled job gets SIGINT and seconds later SIGTERM: neither may stop a cleanup already running."""
    previous = [(number, signal.signal(number, signal.SIG_IGN)) for number in SIGNALS]
    try:
        yield
    finally:
        for number, handler in previous:
            signal.signal(number, handler)


class EmailProof:
    def __init__(self, cloud, *, now=None, clock=time.monotonic, sleep=time.sleep, log=print):
        self.cloud, self.db = cloud, cloud.db
        self.now = now or (lambda: datetime.now(timezone.utc))
        self.clock, self.sleep, self.log = clock, sleep, log
        self.window = self.db.collection(staging_mail.COLLECTION).document(staging_mail.DOCUMENT)

    def wait(self, label, check, seconds=STEP_SECONDS):
        deadline = self.clock() + seconds
        while True:
            result = check()
            if result:
                self.log(f'ok: {label}')
                return result
            if self.clock() >= deadline:
                raise Failure(f'timed out waiting for: {label}')
            self.sleep(POLL_SECONDS)

    def run(self):
        email = recipient_of(self.db)
        started = self.now()
        if staging_mail.DAILY_LIMIT - staging_mail.sent_today(self.window.get().to_dict(), started) < MAILS:
            raise Failure(f'fewer than {MAILS} staging mails left today')
        stamp = started.strftime('%Y%m%d%H%M%S')
        event_id, title = f'test-email-{stamp}', f'TEST EMAIL {stamp}'
        collection = self.db.collection
        refs = dict(
            event=collection('events').document(event_id),
            member=collection('memberships').document(f'test-email-member-{stamp}'),
            participant=collection('participants').document(event_id).collection('participants_event')
            .document(f'test-email-participant-{stamp}'),
            job=collection('location_jobs').document(f'test-email-job-{stamp}'))
        run = dict(email=email, event_id=event_id, title=title, started=started, refs=refs, participant_created=False,
                   had_account=self.cloud.account(email) is not None,
                   analytics_before={row.id for row in collection('analytics_jobs').stream()})
        failures = []
        try:
            self.send(run)
        except Exception as error:
            failures.append(describe(error))
        finally:  # also after a cancellation: close the window and remove the synthetic data
            with uninterrupted():
                failures += self.clean(run)
        if failures:
            raise Failure('; '.join(failures))

    def send(self, run):
        refs, started = run['refs'], run['started']
        person = dict(name=NAME, surname=SURNAME, email=run['email'], phone='+999000000', birthdate='01-01-1990')
        self.log(mail_window.apply('open', self.window, self.now(), WINDOW_MINUTES))
        refs['event'].create(dict(title=run['title'], slug=run['event_id'], status='ended', participantsCount=0,
            date=(started + timedelta(days=30)).strftime('%d-%m-%Y'), startTime='22:00', endTime='06:00',
            locationHint='Prova tecnica'))
        refs['member'].create(dict(person, start_date=started.isoformat(), end_date=f'31-12-{started.year}',
            subscription_valid=True, membership_type='manual', membership_years=[started.year],
            send_card_on_create=True, membership_sent=False, newsletter_consent=False))

        def card():
            data = refs['member'].get().to_dict() or {}
            return data.get('membership_sent') and data.get('uid')
        self.wait('member card email', card)
        refs['participant'].create(dict(person, event_id=run['event_id'], send_ticket_on_create=True,
            ticket_sent=False, location_sent=False, newsletterConsent=False, entered=False, price=0, createdAt=started))
        run['participant_created'] = True
        self.wait('ticket email', lambda: (refs['participant'].get().to_dict() or {}).get('ticket_sent'))
        refs['job'].create(dict(type='send_location', status='queued', event_id=run['event_id'],
            address='Indirizzo di prova', link='https://example.com/mappa', message='Prova email di staging',
            total=1, sent=0, failed=0, failed_ids=[], percent=0, created_at=started, updated_at=self.now()))

        def finished():
            data = refs['job'].get().to_dict() or {}
            return data if data.get('status') in ('completed', 'failed') else None
        job = self.wait('location job finished', finished)
        if not (job.get('status') == 'completed' and job.get('sent') == 1 and job.get('failed') == 0 and
                (refs['participant'].get().to_dict() or {}).get('location_sent')):
            raise Failure('location email was not sent')

    def new_analytics_jobs(self, run):
        """Rebuild jobs caused by this run; anything older or about another event is left alone."""
        rows = []
        for row in self.db.collection('analytics_jobs').stream():
            data = row.to_dict() or {}
            if row.id not in run['analytics_before'] and (
                    data.get('target_event_id') == run['event_id'] or data.get('reason') == 'membership_written'):
                rows.append((row, data))
        return rows

    def settle_analytics(self, run):
        state = dict(seen=None, since=self.clock())

        def quiet():
            rows = self.new_analytics_jobs(run)
            seen = sorted((row.id, data.get('status')) for row, data in rows)
            # The new participant must have caused a rebuild of the test event: silence alone proves nothing.
            missing = run['participant_created'] and \
                not any(data.get('target_event_id') == run['event_id'] for _, data in rows)
            if missing or seen != state['seen'] or any(status in ('queued', 'running') for _, status in seen):
                state.update(seen=seen, since=self.clock())
                return None
            return self.clock() - state['since'] >= QUIET_SECONDS
        self.wait('statistics rebuilt', quiet, SETTLE_SECONDS)
        if any(status == 'failed' for _, status in state['seen']):
            raise Failure('a statistics rebuild failed')

    def clean(self, run):
        problems, refs = [], run['refs']

        def attempt(label, action):
            try:
                action()
            except Exception as error:
                problems.append(f'cleanup, {label}: {describe(error)}')
                self.log(problems[-1])  # visible even if the job is killed before the end
        attempt('close mail window',
                lambda: self.log(mail_window.apply('close', self.window, self.now())))
        # The stored link names the PDF; the derived path covers a ticket saved before the link was recorded.
        objects = {f"tickets/{run['title']}/{NAME}_{SURNAME}_ticket.pdf"}

        def stored_ticket():
            url = (refs['participant'].get().to_dict() or {}).get('ticket_pdf_url') or ''
            name = unquote(url.partition(f'/{BUCKET}/')[2])
            if name.startswith(f"tickets/{run['title']}/"):
                objects.add(name)
        attempt('read ticket link', stored_ticket)

        def remove(collection):
            attempt(f'delete {collection}', self.db.collection(collection).document(run['event_id']).delete)
        # Deletes come before any waiting: a cancelled job has only seconds. The event goes first, so the rebuilds
        # started by deleting its participant and member no longer count it.
        for key in ('event', 'participant', 'member', 'job'):
            attempt(f'delete {key}', refs[key].delete)
        remove('event_locations')
        for name in sorted(objects):
            attempt('delete ticket PDF', lambda name=name: self.cloud.delete_object(name))

        def remove_account():
            account = self.cloud.account(run['email'])
            # Only an account that did not exist and was created during this run.
            if not run['had_account'] and account and \
                    int(account.get('createdAt', 0)) / 1000 >= run['started'].timestamp() - 60:
                self.cloud.delete_account(account['localId'])
                if self.cloud.account(run['email']):
                    raise Failure('test account still present')
        attempt('delete test account', remove_account)

        def remove_messages():
            # A failed ticket send files a message with the recipient in the admin inbox.
            for row in self.db.collection('contact_message').stream():
                if (row.to_dict() or {}).get('participant_id') == refs['participant'].id:
                    row.reference.delete()
        attempt('delete failure messages', remove_messages)
        attempt('statistics', lambda: self.settle_analytics(run))
        remove('analytics_event')  # written by the rebuilds, so only after they settle

        def remove_jobs():
            for row, _ in self.new_analytics_jobs(run):
                row.reference.delete()
        attempt('delete statistics jobs', remove_jobs)

        def residuals():
            left = [key for key, ref in refs.items() if ref.get().exists]
            if left:
                raise Failure('still present: ' + ', '.join(left))
        attempt('check', residuals)
        return problems


class Cloud:
    """Staging Firestore plus the two REST calls the test identity is allowed to make."""

    def __init__(self, db, session, headers):
        self.db, self.session, self.headers = db, session, headers

    def _identity(self, action, body):
        response = self.session.post(
            f'https://identitytoolkit.googleapis.com/v1/projects/{PROJECT}/accounts:{action}',
            json=body, headers=self.headers, timeout=30)
        if response.status_code != 200:
            raise Failure(f'account {action} refused ({response.status_code})')
        return response.json()

    def account(self, email):
        users = self._identity('lookup', {'email': [email]}).get('users') or []
        return users[0] if users else None

    def delete_account(self, uid):
        self._identity('delete', {'localId': uid})

    def delete_object(self, name):
        response = self.session.delete(
            f'https://storage.googleapis.com/storage/v1/b/{BUCKET}/o/{quote(name, safe="")}',
            headers=self.headers, timeout=30)
        if response.status_code not in (200, 204, 404):
            raise Failure(f'storage delete refused ({response.status_code})')


def connect(env):
    if env.get('FIRESTORE_EMULATOR_HOST'):
        raise Failure('emulator host must not be set')
    import requests
    from google.cloud import firestore
    if env.get('GITHUB_ACTIONS') == 'true':
        import google.auth
        from google.auth.transport.requests import Request
        credentials, _ = google.auth.default(scopes=['https://www.googleapis.com/auth/cloud-platform'])
        credentials.refresh(Request())
        headers = {'Authorization': f'Bearer {credentials.token}'}
    else:  # owner laptop: the signed-in gcloud account
        from google.oauth2.credentials import Credentials
        token = subprocess.run(['gcloud', 'auth', 'print-access-token'], capture_output=True, text=True,
                               check=True).stdout.strip()
        credentials = Credentials(token)
        headers = {'Authorization': f'Bearer {token}', 'x-goog-user-project': PROJECT}
    return Cloud(firestore.Client(project=PROJECT, credentials=credentials), requests.Session(), headers)


def report(env, line):
    print(line)
    if env.get('GITHUB_STEP_SUMMARY'):
        with open(env['GITHUB_STEP_SUMMARY'], 'a', encoding='utf-8') as handle:
            handle.write(line + '\n')


def main(argv=None, env=os.environ):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('action', choices=['run', 'window', 'set-recipient'])
    args = parser.parse_args(argv)

    def stop(*_):
        raise SystemExit(1)  # a cancelled job still runs the cleanup
    for number in SIGNALS:
        signal.signal(number, stop)
    try:
        cloud = connect(env)
        if args.action == 'run':
            EmailProof(cloud).run()
            report(env, f'Staging email tests PASSED: {MAILS} mails accepted, test data removed.')
        elif args.action == 'window':
            window = cloud.db.collection(staging_mail.COLLECTION).document(staging_mail.DOCUMENT)
            report(env, mail_window.apply('open', window, datetime.now(timezone.utc)))
            report(env, 'No email test was run. The window closes by itself.')
        else:
            value = sys.stdin.readline().strip().lower()
            if not is_address(value):
                raise Failure('one exact email address expected on standard input')
            cloud.db.collection(staging_mail.COLLECTION).document('email_test').set({'recipient': value})
            print('Test recipient stored.')
    except Exception as error:
        report(env, f'Staging email {args.action} FAILED: {describe(error)}')
        if env.get('GITHUB_ACTIONS') == 'true':
            report(env, RETRY)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
