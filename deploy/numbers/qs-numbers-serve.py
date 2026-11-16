#!/usr/bin/env python3
"""qs-numbers-serve: counts about quizspacee.com for the owner, on request (deploy/numbers/README.md).

It listens on the private link only (10.66.0.1:9391) and answers one caller, the relay on the Oracle machine (10.66.0.2), when
it sends the key. It returns numbers only: the day's summary of the access logs (through qs-numbers-files, the same code that
writes the nightly summary) and the day's counts from the database (public.site_numbers, through qs-numbers-db). It holds no
login to anything else, can reach nothing else and can change nothing. Nothing calls it on a schedule.

    GET /v1/health
    GET /v1/day?date=YYYY-MM-DD
    GET /v1/days?from=YYYY-MM-DD&to=YYYY-MM-DD      at most 31 days
"""

import datetime
import hmac
import http.server
import json
import os
import re
import socket
import socketserver
import subprocess
import sys
import threading
import time
import traceback
from urllib.parse import parse_qs, urlsplit

IST = datetime.timezone(datetime.timedelta(hours=5, minutes=30))
BIND = (os.environ.get('QS_NUMBERS_BIND', '10.66.0.1'), int(os.environ.get('QS_NUMBERS_PORT', '9391')))
PEER = os.environ.get('QS_NUMBERS_PEER', '10.66.0.2')
FILES_SOCKET = os.environ.get('QS_NUMBERS_FILES_SOCKET', '/run/qs-numbers/files.sock')
DB_SOCKET_DIR = os.environ.get('QS_NUMBERS_DB_DIR', '/run/qs-numbers')
PSQL = os.environ.get('QS_NUMBERS_PSQL', '/usr/bin/psql')
CREDENTIALS = os.environ.get('CREDENTIALS_DIRECTORY', '/etc/qs-numbers')
OLDEST = datetime.date(2025, 1, 1)
MOST_DAYS = 31

with open(os.path.join(CREDENTIALS, 'key'), 'rb') as _f:
    KEY = _f.read().strip()
if len(KEY) < 32:
    sys.exit('qs-numbers: the key is missing or too short')
# The counts-only role's password, from the last field of the one line in pgpass. It is handed to the database's client in its
# environment: the client refuses a password file that systemd passes in, because of the way systemd sets that file's rights.
try:
    with open(os.path.join(CREDENTIALS, 'pgpass')) as _f:
        DB_PASSWORD = _f.readline().strip().rsplit(':', 1)[-1]
except OSError:
    DB_PASSWORD = ''

_cache: dict[datetime.date, tuple[float, dict]] = {}
_locks: dict[datetime.date, threading.Lock] = {}
_guard = threading.Lock()


def note(text: str) -> None:
    print(text, file=sys.stderr, flush=True)


def today() -> datetime.date:
    return datetime.datetime.now(IST).date()


def parse_day(text: str) -> datetime.date | None:
    if not re.fullmatch(r'\d{4}-\d\d-\d\d', text or ''):
        return None
    try:
        day = datetime.date.fromisoformat(text)
    except ValueError:
        return None
    return day if OLDEST <= day <= today() else None


def from_files(day: datetime.date) -> dict:
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as s:
        s.settimeout(170)
        s.connect(FILES_SOCKET)
        s.sendall(day.isoformat().encode() + b'\n')
        s.shutdown(socket.SHUT_WR)
        parts, size = [], 0
        while True:
            chunk = s.recv(65536)
            if not chunk:
                break
            size += len(chunk)
            if size > 4_000_000:
                raise ValueError('the log summary is too large')
            parts.append(chunk)
    value = json.loads(b''.join(parts))
    if not isinstance(value, dict):
        raise ValueError('the log summary is not an object')
    return value


def from_database(day: datetime.date) -> dict:
    # The date was parsed above, so the text put into the statement is ten characters of digits and dashes.
    env = {'PATH': '/usr/bin:/bin', 'PGPASSWORD': DB_PASSWORD, 'PGCONNECT_TIMEOUT': '5', 'PGAPPNAME': 'qs-numbers',
           'LANG': 'C.UTF-8'}
    p = subprocess.run([PSQL, '-X', '-w', '-qAt', '-h', DB_SOCKET_DIR, '-p', '5432', '-U', 'qs_numbers', '-d', 'postgres',
                        '-v', 'ON_ERROR_STOP=1', '-c', "select public.site_numbers('%s'::date)" % day.isoformat()],
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=25, env=env)
    if p.returncode != 0:
        raise RuntimeError(p.stderr.decode('utf-8', 'replace').strip()[:300])
    value = json.loads(p.stdout)
    if not isinstance(value, dict):
        raise ValueError('the database answer is not an object')
    return value


def build(day: datetime.date) -> dict:
    now = datetime.datetime.now(IST)
    out = {'day': day.isoformat(), 'is_today': day == now.date(), 'counted_at': now.strftime('%Y-%m-%d %H:%M IST')}
    try:
        out['site'] = from_files(day)
    except Exception as e:  # each half stands alone: one failing must not hide the other
        note('files %s: %r' % (day, e))
        out['site'] = {'error': 'the log summary could not be read'}
    try:
        out['database'] = from_database(day)
    except Exception as e:
        note('database %s: %r' % (day, e))
        out['database'] = {'error': 'the database counts could not be read'}
    return out


def day_numbers(day: datetime.date) -> dict:
    """One count at a time per day; today is kept for a minute, a past day for fifteen."""
    with _guard:
        lock = _locks.setdefault(day, threading.Lock())
    with lock:
        hit = _cache.get(day)
        if hit and hit[0] > time.monotonic():
            return hit[1]
        value = build(day)
        whole = 'error' not in value['site'] and 'error' not in value['database']
        keep = (60 if day >= today() else 900) if whole else 5
        with _guard:
            if len(_cache) > 80:
                _cache.clear()
            _cache[day] = (time.monotonic() + keep, value)
        return value


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.0'
    server_version = 'qs-numbers'
    sys_version = ''
    timeout = 15

    def log_message(self, format, *args):  # noqa: A002 (the base class's name)
        pass

    def route(self) -> tuple[int, dict]:
        if self.client_address[0] != PEER:
            return 403, {'error': 'not allowed'}
        header = self.headers.get('Authorization', '')
        if not header.startswith('Bearer ') or not hmac.compare_digest(header[7:].strip().encode(), KEY):
            time.sleep(1)
            return 401, {'error': 'the key is missing or wrong'}
        url = urlsplit(self.path)
        q = parse_qs(url.query)
        if url.path == '/v1/health':
            return 200, {'ok': True, 'time': datetime.datetime.now(IST).strftime('%Y-%m-%d %H:%M IST')}
        if url.path == '/v1/day':
            day = parse_day((q.get('date') or [''])[0])
            if day is None:
                return 400, {'error': 'date must be a day up to today, as YYYY-MM-DD'}
            return 200, day_numbers(day)
        if url.path == '/v1/days':
            first, last = parse_day((q.get('from') or [''])[0]), parse_day((q.get('to') or [''])[0])
            if first is None or last is None or last < first or (last - first).days >= MOST_DAYS:
                return 400, {'error': 'from and to must be days up to today, at most %d days apart' % MOST_DAYS}
            days = [first + datetime.timedelta(days=i) for i in range((last - first).days + 1)]
            return 200, {'days': [day_numbers(d) for d in days]}
        return 404, {'error': 'no such address'}

    def do_GET(self):  # noqa: N802 (the base class's name)
        started = time.monotonic()
        try:
            code, body = self.route()
        except Exception:
            note(traceback.format_exc())
            code, body = 500, {'error': 'something went wrong here'}
        data = json.dumps(body).encode()
        try:
            self.send_response(code)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(data)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(data)
        except OSError:
            pass
        note('%s %s %d %.1fs' % (self.client_address[0], urlsplit(self.path).path[:40], code, time.monotonic() - started))


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True
    request_queue_size = 8


def main() -> int:
    server = Server(BIND, Handler)
    note('qs-numbers listening on %s:%d for %s' % (BIND[0], BIND[1], PEER))
    server.serve_forever()
    return 0


if __name__ == '__main__':
    sys.exit(main())
