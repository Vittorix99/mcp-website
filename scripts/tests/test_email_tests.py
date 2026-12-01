"""The staging email proof against an in-memory staging that imitates the triggers."""
from datetime import datetime, timezone
import importlib.util
from pathlib import Path
import signal

import pytest

_spec = importlib.util.spec_from_file_location(
    'email_tests', Path(__file__).resolve().parents[1] / 'staging/email_tests.py')
email_tests = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(email_tests)

NOW = datetime(2026, 12, 1, 12, 0, tzinfo=timezone.utc)
EMAIL = 'test.box@example.test'


class Snapshot:
    def __init__(self, ref):
        self.reference, self.id = ref, ref.path.rsplit('/', 1)[-1]
        data = ref.db.docs.get(ref.path)
        self.exists, self._data = data is not None, data

    def to_dict(self):
        return None if self._data is None else dict(self._data)


class Reference:
    def __init__(self, db, path):
        self.db, self.path = db, path

    @property
    def id(self):
        return self.path.rsplit('/', 1)[-1]

    def collection(self, name):
        return Collection(self.db, f'{self.path}/{name}')

    def get(self):
        return Snapshot(self)

    def create(self, data):
        assert self.path not in self.db.docs
        self.db.docs[self.path] = dict(data)
        self.db.created.append(self.path)
        self.db.on_create(self.path, self.db.docs[self.path])

    def set(self, data, merge=False):
        self.db.docs[self.path] = {**(self.db.docs.get(self.path, {}) if merge else {}), **data}

    def delete(self):
        if self.path.split('/')[0] in self.db.undeletable:
            raise RuntimeError(f'cannot delete data of {EMAIL}')
        self.db.deleted.append(self.path.split('/')[0])
        self.db.docs.pop(self.path, None)


class Collection:
    def __init__(self, db, path):
        self.db, self.path = db, path

    def document(self, name):
        return Reference(self.db, f'{self.path}/{name}')

    def stream(self):
        depth = self.path.count('/') + 1
        return [Snapshot(Reference(self.db, path)) for path in list(self.db.docs)
                if path.startswith(self.path + '/') and path.count('/') == depth]


class Staging:
    """Firestore, Auth and Storage; `broken` names the trigger behaviour that fails."""

    def __init__(self, broken=(), account=None, docs=None):
        self.broken, self.accounts, self.deleted_objects = set(broken), {}, []
        self.docs = {'staging_controls/email_test': {'recipient': EMAIL}, **(docs or {})}
        self.created, self.deleted, self.undeletable = [], [], set()
        if account:
            self.accounts[EMAIL] = account
        self.db = self

    def collection(self, name):
        return Collection(self, name)

    def window_open(self):
        window = self.docs.get('staging_controls/mail_window', {}).get('open_until')
        return bool(window) and window > NOW

    def on_create(self, path, data):
        kind = path.split('/')[0]
        if kind == 'memberships' and 'card' not in self.broken:
            assert self.window_open()
            self.accounts.setdefault(EMAIL, {'localId': 'uid-1', 'createdAt': str(int(NOW.timestamp() * 1000))})
            data.update(membership_sent=True, uid=self.accounts[EMAIL]['localId'])
            self.docs['analytics_jobs/member'] = {'reason': 'membership_written', 'status': 'completed'}
        if kind == 'participants' and 'ticket' not in self.broken:
            event_id = data['event_id']
            title = self.docs[f'events/{event_id}']['title']
            data.update(ticket_sent=True, ticket_pdf_url='https://storage.googleapis.com/'
                        f'{email_tests.BUCKET}/tickets/{title.replace(" ", "%20")}/Prova_Email_ticket.pdf')
            if 'no-statistics' not in self.broken:
                self.docs['analytics_jobs/event'] = {'target_event_id': event_id, 'reason': 'participant_written',
                    'status': 'failed' if 'analytics' in self.broken else 'completed'}
        if kind == 'participants' and 'ticket' in self.broken:
            self.docs['contact_message/failed'] = {'participant_id': path.rsplit('/', 1)[-1], 'email': EMAIL}
        if kind == 'location_jobs':
            failed = 'location' in self.broken
            data.update(status='completed', sent=0 if failed else 1, failed=1 if failed else 0)
            participant = next(p for p in self.docs if p.startswith(f"participants/{data['event_id']}/"))
            self.docs[participant]['location_sent'] = not failed

    def account(self, email):
        return self.accounts.get(email)

    def delete_account(self, uid):
        self.accounts = {email: row for email, row in self.accounts.items() if row['localId'] != uid}

    def delete_object(self, name):
        self.deleted_objects.append(name)


def proof(staging):
    elapsed, lines = [0.0], []
    runner = email_tests.EmailProof(staging, now=lambda: NOW, clock=lambda: elapsed[0],
        sleep=lambda seconds: elapsed.__setitem__(0, elapsed[0] + seconds), log=lines.append)
    return runner, lines


def leftovers(staging):
    return sorted(path for path in staging.docs if not path.startswith('staging_controls/'))


def test_three_mails_pass_and_nothing_created_by_the_run_remains():
    staging = Staging()
    runner, lines = proof(staging)
    runner.run()
    assert [path.split('/')[0] for path in staging.created] == [
        'events', 'memberships', 'participants', 'location_jobs']
    assert leftovers(staging) == [] and staging.accounts == {} and not staging.window_open()
    assert staging.deleted_objects == ['tickets/TEST EMAIL 20261201120000/Prova_Email_ticket.pdf']
    assert EMAIL not in ' '.join(lines)


@pytest.mark.parametrize('broken,message', [('card', 'member card email'), ('ticket', 'ticket email'),
    ('location', 'location email was not sent'), ('analytics', 'statistics rebuild failed'),
    ('no-statistics', 'timed out waiting for: statistics rebuilt')])
def test_any_failed_step_fails_the_run_and_still_cleans_up(broken, message):
    staging = Staging(broken=[broken])
    runner, lines = proof(staging)
    with pytest.raises(email_tests.Failure, match=message):
        runner.run()
    assert leftovers(staging) == [] and staging.accounts == {} and not staging.window_open()
    assert EMAIL not in ' '.join(lines)


def test_an_account_that_existed_before_is_kept():
    account = {'localId': 'owner', 'createdAt': '1000'}
    staging = Staging(account=account)
    proof(staging)[0].run()
    assert staging.accounts == {EMAIL: account}


def test_older_data_and_statistics_jobs_are_never_touched():
    kept = {'analytics_jobs/old': {'reason': 'membership_written', 'status': 'completed'},
            'memberships/real': {'email': EMAIL}, 'events/real': {'title': 'Real'}}
    staging = Staging(docs=kept)
    proof(staging)[0].run()
    assert leftovers(staging) == sorted(kept)


@pytest.mark.parametrize('window,docs', [({'day': '2026-12-01', 'sent': 8}, {}), (None, {'staging_controls/email_test': {}}),
    (None, {'staging_controls/email_test': {'recipient': 'a@b.test,c@d.test'}})])
def test_nothing_is_written_without_quota_or_a_single_recipient(window, docs):
    if window:
        docs = {'staging_controls/mail_window': window}
    staging = Staging(docs=docs)
    with pytest.raises(email_tests.Failure):
        proof(staging)[0].run()
    assert staging.created == [] and not staging.window_open()


def test_a_cleanup_error_is_reported_without_details_and_the_rest_is_removed():
    staging = Staging()
    staging.undeletable = {'memberships'}
    with pytest.raises(email_tests.Failure) as error:
        proof(staging)[0].run()
    assert 'delete member: RuntimeError' in str(error.value) and EMAIL not in str(error.value)
    assert [path.split('/')[0] for path in leftovers(staging)] == ['memberships']
    assert staging.accounts == {}


def test_a_cancelled_run_closes_the_window_and_cleans_up():
    staging = Staging(broken=['ticket'])
    runner, _ = proof(staging)
    waited = runner.wait

    def cancel(label, check, seconds=email_tests.STEP_SECONDS):
        if label == 'ticket email':
            raise KeyboardInterrupt
        return waited(label, check, seconds)
    runner.wait = cancel
    with pytest.raises(KeyboardInterrupt):
        runner.run()
    assert leftovers(staging) == [] and not staging.window_open()


def test_the_event_is_deleted_before_the_writes_that_rebuild_statistics():
    staging = Staging()
    proof(staging)[0].run()
    order = staging.deleted
    assert order.index('events') < order.index('participants') < order.index('memberships')
    assert order.index('analytics_event') < order.index('analytics_jobs')


def test_all_test_data_is_gone_before_waiting_for_statistics():
    staging = Staging()
    runner, _ = proof(staging)
    seen = []

    def killed(run):
        seen.append((leftovers(staging), dict(staging.accounts), list(staging.deleted_objects)))
        raise KeyboardInterrupt  # the runner stops the process while it waits
    runner.settle_analytics = killed
    with pytest.raises(KeyboardInterrupt):
        runner.run()
    paths, accounts, objects = seen[0]
    assert {path.split('/')[0] for path in paths} == {'analytics_jobs'} and accounts == {} and objects


def test_signals_arriving_during_the_cleanup_do_not_stop_it():
    staging = Staging()
    delete_object = staging.delete_object

    def cancel_twice(name):
        signal.raise_signal(signal.SIGINT)
        signal.raise_signal(signal.SIGTERM)
        delete_object(name)
    staging.delete_object = cancel_twice

    def stop(*_):
        raise SystemExit(1)
    previous = [(number, signal.signal(number, stop)) for number in email_tests.SIGNALS]
    try:
        proof(staging)[0].run()
        assert [signal.getsignal(number) for number in email_tests.SIGNALS] == [stop, stop]
    finally:
        for number, handler in previous:
            signal.signal(number, handler)
    assert leftovers(staging) == [] and staging.accounts == {}


def test_a_failed_ticket_message_of_this_run_is_removed_and_others_are_kept():
    other = {'contact_message/real': {'participant_id': 'someone', 'email': 'person@example.test'}}
    staging = Staging(broken=['ticket'], docs=other)
    with pytest.raises(email_tests.Failure):
        proof(staging)[0].run()
    assert leftovers(staging) == ['contact_message/real']


def test_only_staging_is_addressed_and_the_emulator_is_refused():
    assert email_tests.PROJECT == 'mcp-website-dev-39539'
    with pytest.raises(email_tests.Failure):
        email_tests.connect({'FIRESTORE_EMULATOR_HOST': '127.0.0.1:8080'})


def test_a_library_error_never_reaches_the_public_summary(tmp_path, monkeypatch, capsys):
    def broken(env):
        raise RuntimeError(f'request for {EMAIL} refused')
    monkeypatch.setattr(email_tests, 'connect', broken)
    monkeypatch.setattr(email_tests.signal, 'signal', lambda *a: None)
    summary = tmp_path / 'summary'
    assert email_tests.main(['run'], {'GITHUB_STEP_SUMMARY': str(summary)}) == 1
    assert summary.read_text() == 'Staging email run FAILED: RuntimeError\n'
    assert email_tests.main(['run'], {'GITHUB_ACTIONS': 'true', 'GITHUB_STEP_SUMMARY': str(summary)}) == 1
    assert 'Do not use "Re-run jobs"' in summary.read_text()
    assert EMAIL not in capsys.readouterr().out
