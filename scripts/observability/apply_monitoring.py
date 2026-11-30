#!/usr/bin/env python3
"""Create or update the versioned Cloud Monitoring dashboard and alert policies in `monitoring/`.

With no mode flag this is a dry run: it reads only the local files. --check runs read-only queries with the dashboard
and alert filters. --apply writes to the project, using the current gcloud login. Re-running updates the same
resources: policies are matched by their `mcp_key` label, the dashboard by its display name; nothing is deleted.
"""
import argparse
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import re
import subprocess
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[2]
DEFINITIONS = Path(__file__).resolve().parent / 'monitoring'
MONITORING = 'https://monitoring.googleapis.com'
LOG_ENTRIES = 'https://logging.googleapis.com/v2/entries:list'
OWNER = 'mcp-monitoring'
# `enabled` is left out on purpose: a policy the owner disabled stays disabled.
UPDATE_MASK = 'displayName,userLabels,severity,combiner,conditions,alertStrategy,documentation,notificationChannels'


class MonitoringError(RuntimeError):
    pass


def projects():
    catalog = json.loads((ROOT / 'mcp-backend/functions/config/environment_catalog.json').read_text())['environments']
    return [catalog[name]['project_id'] for name in ('staging', 'production')]


def definitions(project):
    def load(path):
        return json.loads(path.read_text(encoding='utf-8').replace('${PROJECT_ID}', project))
    policies = [load(path) for path in sorted((DEFINITIONS / 'alerts').glob('*.json'))]
    return load(DEFINITIONS / 'dashboard.json'), policies


def gcloud_token():
    try:
        result = subprocess.run(['gcloud', 'auth', 'print-access-token'], capture_output=True, text=True, check=True)
    except (OSError, subprocess.CalledProcessError):
        raise MonitoringError('Cannot get a gcloud access token; run `gcloud auth login` first') from None
    return result.stdout.strip()


def client(token, project, opener=urlopen):
    def call(method, url, body=None):
        request = Request(url, method=method, data=None if body is None else json.dumps(body).encode(),
            headers={'Authorization': f'Bearer {token}', 'Content-Type': 'application/json',
                     'x-goog-user-project': project})
        try:
            with opener(request, timeout=90) as response:
                return json.load(response)
        except HTTPError as error:
            try:
                message = json.load(error)['error']['message']
            except (ValueError, KeyError, TypeError):
                message = 'no details'
            raise MonitoringError(f'HTTP {error.code} on {method} {url.split("?")[0]}: {message}') from None
        except URLError as error:
            raise MonitoringError(f'Cannot reach {url.split("?")[0]}: {error.reason}') from None
    return call


def listing(call, url, field):
    items, token = [], ''
    while True:
        page = call('GET', url + (f'?{urlencode({"pageToken": token})}' if token else ''))
        items += page.get(field, [])
        token = page.get('nextPageToken', '')
        if not token:
            return items


def _single(matches, label):
    if len(matches) > 1:
        raise MonitoringError(f'{len(matches)} existing resources match {label}; remove the duplicates first')
    return matches[0] if matches else None


def plan_dashboard(call, project, dashboard):
    base = f'{MONITORING}/v1/projects/{project}/dashboards'
    title = dashboard['displayName']
    found = _single([item for item in listing(call, base, 'dashboards') if item.get('displayName') == title], title)
    if not found:
        return [('create dashboard', title, 'POST', base, dashboard)]
    body = {**dashboard, 'name': found['name'], 'etag': found['etag']}
    return [('update dashboard', title, 'PATCH', f'{MONITORING}/v1/{found["name"]}', body)]


def plan_policies(call, project, policies, channels):
    for channel in channels:
        call('GET', f'{MONITORING}/v3/{channel}')  # Fails before any write if the channel does not exist.
    base = f'{MONITORING}/v3/projects/{project}/alertPolicies'
    existing = listing(call, base, 'alertPolicies')
    steps = []
    for policy in policies:
        key = policy['userLabels']['mcp_key']
        found = _single([item for item in existing if item.get('userLabels', {}).get('managed_by') == OWNER
                         and item['userLabels'].get('mcp_key') == key], key)
        body = {**policy, 'notificationChannels': channels}
        if not found:
            steps.append(('create alert', key, 'POST', base, body))
            continue
        conditions = [dict(condition) for condition in body['conditions']]
        if len(conditions) == len(found.get('conditions', [])) == 1:
            conditions[0]['name'] = found['conditions'][0]['name']
        body = {**body, 'name': found['name'], 'conditions': conditions}
        url = f'{MONITORING}/v3/{found["name"]}?{urlencode({"updateMask": UPDATE_MASK})}'
        steps.append(('update alert', key, 'PATCH', url, body))
    return steps


def apply(call, project, parts, channels, out=print):
    dashboard, policies = definitions(project)
    steps = []  # Every lookup happens before the first write.
    if 'dashboard' in parts:
        steps += plan_dashboard(call, project, dashboard)
    if 'alerts' in parts:
        steps += plan_policies(call, project, policies, channels)
    for action, label, method, url, body in steps:
        call(method, url, body)
        out(f'{action}: {label}')


def check(call, project, out=print, now=None, max_pages=40):
    """Read-only: the API accepts every filter; counts show what each alert would have matched in 30 days."""
    now = now or datetime.now(timezone.utc)
    stamp = '%Y-%m-%dT%H:%M:%SZ'
    dashboard, policies = definitions(project)
    metric_queries = {}
    for widget in dashboard['gridLayout']['widgets']:
        for data_set in widget.get('xyChart', {}).get('dataSets', []):
            query = data_set['timeSeriesQuery']['timeSeriesFilter']
            metric_queries[widget['title']] = (query['filter'], query['aggregation'])
    log_filters = {}
    for policy in policies:
        for condition in policy['conditions']:
            if 'conditionThreshold' in condition:
                threshold = condition['conditionThreshold']
                metric_queries[policy['displayName']] = (threshold['filter'], threshold['aggregations'][0])
            else:
                log_filters[policy['displayName']] = condition['conditionMatchedLog']['filter']
    for title, (metric_filter, aggregation) in metric_queries.items():
        query = [('filter', metric_filter), ('interval.startTime', (now - timedelta(days=1)).strftime(stamp)),
                 ('interval.endTime', now.strftime(stamp))]
        for name, value in aggregation.items():
            query += [(f'aggregation.{name}', item) for item in (value if isinstance(value, list) else [value])]
        data = call('GET', f'{MONITORING}/v3/projects/{project}/timeSeries?{urlencode(query)}')
        out(f'metric ok, {len(data.get("timeSeries", []))} series in 24h: {title}')
    since = (now - timedelta(days=30)).strftime(stamp)
    for title, log_filter in log_filters.items():
        body = {'resourceNames': [f'projects/{project}'], 'pageSize': 1000,
                'filter': f'timestamp>="{since}" AND ({log_filter})'}
        count, pages = 0, 0
        while pages < max_pages:
            data = call('POST', LOG_ENTRIES, body)
            count, pages = count + len(data.get('entries', [])), pages + 1
            if not data.get('nextPageToken'):
                break
            body = {**body, 'pageToken': data['nextPageToken']}
        partial = ' (partial scan)' if data.get('nextPageToken') else ''
        out(f'log filter ok, {count} entries in 30 days{partial}: {title}')


def main(argv=None, *, opener=urlopen, token=gcloud_token):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--project', required=True, choices=projects())
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--apply', action='store_true', help='write to the project')
    mode.add_argument('--check', action='store_true', help='read-only validation against the project')
    mode.add_argument('--list-channels', action='store_true',
        help='read-only: names and types of the existing notification channels, never their addresses')
    parser.add_argument('--only', choices=['dashboard', 'alerts'], help='default: both')
    parser.add_argument('--notification-channel', action='append', default=[], metavar='NAME',
        help='projects/PROJECT/notificationChannels/ID; repeatable; replaces the channels of every alert')
    args = parser.parse_args(argv)
    parts = [args.only] if args.only else ['dashboard', 'alerts']
    expected = rf'projects/{re.escape(args.project)}/notificationChannels/[0-9]+'
    if not all(re.fullmatch(expected, channel) for channel in args.notification_channel):
        parser.error(f'--notification-channel must be projects/{args.project}/notificationChannels/<numeric id>')
    if args.apply and 'alerts' in parts and not args.notification_channel:
        parser.error('--apply on alerts needs --notification-channel')
    try:
        if args.apply:
            apply(client(token(), args.project, opener), args.project, parts, args.notification_channel)
        elif args.check:
            check(client(token(), args.project, opener), args.project)
        elif args.list_channels:
            call = client(token(), args.project, opener)
            url = f'{MONITORING}/v3/projects/{args.project}/notificationChannels'
            channels = listing(call, url, 'notificationChannels')
            for channel in channels:
                print(f'{channel["name"]}  {channel.get("type")}')
            if not channels:
                print('No notification channel yet.')
        else:
            dashboard, policies = definitions(args.project)
            print(f'Dry run for {args.project}: nothing is read from or written to the cloud.')
            if 'dashboard' in parts:
                print(f'dashboard: {dashboard["displayName"]} ({len(dashboard["gridLayout"]["widgets"])} widgets)')
            if 'alerts' in parts:
                for policy in policies:
                    kind = 'metric' if 'conditionThreshold' in policy['conditions'][0] else 'log match'
                    print(f'alert: {policy["userLabels"]["mcp_key"]} [{kind}] {policy["displayName"]}')
    except MonitoringError as error:
        print(str(error), file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
