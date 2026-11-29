#!/usr/bin/env python3
"""First (possibly cold) and second (warm) response time of HTTP functions, without credentials.

Each function gets two GET requests with an invalid token, all functions at once as an admin page does. The
authentication guard answers 401 before any handler runs, so nothing is read or changed. The first number is a cold
start only if the function was idle (about 15 minutes without requests).
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import re
from time import perf_counter
from urllib.error import HTTPError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[2]
# What the admin analytics, events and event detail pages call.
ADMIN_PAGES = ('admin_get_all_events', 'admin_get_event_funnel', 'admin_get_entrance_flow',
    'admin_get_sales_over_time', 'admin_get_audience_retention', 'admin_get_revenue_breakdown',
    'admin_get_gender_distribution', 'admin_get_age_distribution', 'admin_get_membership_trend',
    'get_memberships', 'get_all_purchases', 'admin_get_event_by_id')


def timed_get(url, *, opener=urlopen):
    request = Request(url, headers={'Authorization': 'Bearer invalid-probe-token'}, method='GET')
    started = perf_counter()
    try:
        with opener(request, timeout=90) as response:
            status = response.status
    except HTTPError as error:
        status = error.code
    return status, perf_counter() - started


def probe(project, functions, *, opener=urlopen):
    def one(name):
        url = f'https://us-central1-{project}.cloudfunctions.net/{name}'
        status, first = timed_get(url, opener=opener)
        again, second = timed_get(url, opener=opener)
        return dict(function=name, status=[status, again], first_s=round(first, 2), second_s=round(second, 2))
    with ThreadPoolExecutor(max_workers=len(functions)) as pool:
        return list(pool.map(one, functions))


def main(argv=None):
    environments = json.loads((ROOT / 'mcp-backend/functions/config/environment_catalog.json').read_text())['environments']
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--environment', choices=['staging', 'production'], required=True)
    parser.add_argument('functions', nargs='*', default=list(ADMIN_PAGES))
    args = parser.parse_args(argv)
    if not all(re.fullmatch(r'[a-z][a-z0-9_]{0,62}', name) for name in args.functions):
        parser.error('function names only')
    rows = probe(environments[args.environment]['project_id'], args.functions)
    print(f'{"function":40}{"status":>10}{"first s":>10}{"second s":>10}')
    for row in rows:
        print(f'{row["function"]:40}{"/".join(map(str, row["status"])):>10}{row["first_s"]:>10.2f}{row["second_s"]:>10.2f}')
    # An unguarded answer means the list is wrong for this probe: say so instead of reporting a timing.
    return 0 if all(status == 401 for row in rows for status in row['status']) else 1


if __name__ == '__main__':
    raise SystemExit(main())
