#!/usr/bin/env python3
"""qs-numbers-files: the part of qs-numbers that reads the logs (deploy/numbers/README.md).

systemd starts it for one connection on a local socket (qs-numbers-files.socket), with no network and a read-only disk. It takes
one line, a date, and answers with that day's summary as JSON: the nightly file when there is one, else counted now by the same
code that writes the nightly file (qs-log-summary), so the figures are the same ones. It adds how fast the site answered, from
the backend dashboard's own minute-by-minute record (the last 24 hours). Counts only.
"""

import datetime
import importlib.machinery
import importlib.util
import json
import os
import re
import statistics
import sys

IST = datetime.timezone(datetime.timedelta(hours=5, minutes=30))
SUMMARY = os.environ.get('QS_NUMBERS_SUMMARY', '/usr/local/sbin/qs-log-summary')
ROOT = os.environ.get('QS_LOG_ROOT', '/var/lib/quizspace-logs')
MONITOR = os.environ.get('QS_NUMBERS_MONITOR', '/srv/qs-monitor/www/data.json')


def summariser():
    loader = importlib.machinery.SourceFileLoader('qs_log_summary', SUMMARY)
    spec = importlib.util.spec_from_loader('qs_log_summary', loader)
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


def speed(day: datetime.date) -> dict | None:
    """How fast the site answered that day, for the minutes the dashboard still holds (it keeps 24 hours)."""
    with open(MONITOR) as f:
        history = json.load(f)['history']
    fields = history['fields']
    at, requests, p95 = fields.index('at'), fields.index('requests'), fields.index('p95_ms')
    start = datetime.datetime.combine(day, datetime.time(), IST).timestamp()
    points = [p for p in history['points'] if start <= p[at] < start + 86400 and isinstance(p[p95], (int, float))]
    if not points:
        return None
    clock = lambda p: datetime.datetime.fromtimestamp(p[at], IST).strftime('%H:%M')
    worst = max(points, key=lambda p: p[p95])
    peak = max(points, key=lambda p: p[requests] or 0)
    return {
        'minutes_measured': len(points),
        'from': clock(points[0]),
        'to': clock(points[-1]),
        'p95_ms_typical_minute': int(statistics.median(p[p95] for p in points)),
        'p95_ms_slowest_minute': int(worst[p95]),
        'slowest_minute_at': clock(worst),
        'requests_in_slowest_minute': int(worst[requests] or 0),
        'requests_in_busiest_minute': int(peak[requests] or 0),
        'busiest_minute_at': clock(peak),
    }


def answer(value: dict) -> int:
    sys.stdout.write(json.dumps(value))
    sys.stdout.flush()
    return 0


def main() -> int:
    sys.dont_write_bytecode = True
    line = sys.stdin.buffer.readline(40).decode('ascii', 'replace').strip()
    if not re.fullmatch(r'\d{4}-\d\d-\d\d', line):
        return answer({'error': 'bad request'})
    try:
        day = datetime.date.fromisoformat(line)
    except ValueError:
        return answer({'error': 'bad request'})
    now = datetime.datetime.now(IST)
    if day > now.date():
        return answer({'error': 'that day has not come yet'})
    nightly = os.path.join(ROOT, 'daily', day.isoformat() + '.json')
    if day < now.date() and os.path.exists(nightly):
        with open(nightly) as f:
            d = json.load(f)
        d['how'] = 'nightly summary'
    else:
        d = summariser().summarise(day)
        if not d.get('requests'):
            return answer({'error': 'no logs are kept for that day'})
        d['how'] = 'counted now'
    d['counted_at'] = now.strftime('%H:%M')
    try:
        d['speed'] = speed(day)
    except (OSError, ValueError, KeyError, TypeError):
        d['speed'] = None
    return answer(d)


if __name__ == '__main__':
    sys.exit(main())
