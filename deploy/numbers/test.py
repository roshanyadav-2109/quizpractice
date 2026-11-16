#!/usr/bin/env python3
"""deploy/numbers/test.py: the whole path on one machine, with made-up logs and a stand-in for the database.

    python3 deploy/numbers/test.py

It writes a day of access-log lines, starts the log reader, the counts address, the relay and the command the way systemd would
(one process per connection on a local socket), and checks the report against the lines it wrote.
"""

import datetime
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
IST = datetime.timezone(datetime.timedelta(hours=5, minutes=30))
failures = []


def check(what, ok, detail=''):
    print(('ok    ' if ok else 'FAIL  ') + what + ('' if ok else '  ' + str(detail)[:400]))
    if not ok:
        failures.append(what)


def per_connection(path, command, env):
    """What a systemd socket with Accept=yes does: one process per connection, the connection as its stdin and stdout."""
    server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    server.bind(path)
    server.listen(4)

    def loop():
        while True:
            try:
                conn, _ = server.accept()
            except OSError:
                return
            subprocess.Popen(command, stdin=conn, stdout=conn, env=env)
            conn.close()
    threading.Thread(target=loop, daemon=True).start()
    return server


def free_port():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


def main():
    tmp = tempfile.mkdtemp(prefix='qsn')
    now = datetime.datetime.now(IST)
    today = now.date()
    start = datetime.datetime.combine(today, datetime.time(), IST).timestamp()
    caddy, root = os.path.join(tmp, 'caddy'), os.path.join(tmp, 'archive')
    os.makedirs(caddy)
    os.makedirs(os.path.join(root, 'daily'))
    os.makedirs(os.path.join(root, 'caddy'))
    browser = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36'

    def line(ts, ip, method, uri, status=200, ua=browser, dest='document', referer=''):
        return json.dumps({'ts': ts, 'status': status, 'client': ip, 'duration': 0.05, 'request': {
            'host': 'quizspacee.com', 'method': method, 'uri': uri, 'headers': {
                'User-Agent': [ua], 'Sec-Fetch-Dest': [dest], 'Referer': [referer], 'Cf-Ipcountry': ['IN']}}})
    rows = []
    for i in range(5):                                   # five real visitors: each opens the home page and runs the site
        ip = '10.1.1.%d' % i
        rows.append(line(start + 60 + i, ip, 'GET', '/' + ('?utm_source=chatgpt.com' if i == 0 else ''), referer='https://www.google.com/' if i == 1 else ''))
        rows.append(line(start + 61 + i, ip, 'GET', '/api/me', dest='empty'))
    for i in range(3):                                   # three of them save practice answers, twice each
        for k in range(2):
            rows.append(line(start + 120 + i + k, '10.1.1.%d' % i, 'PUT', '/api/learning-progress', dest='empty'))
    rows.append(line(start + 200, '10.1.1.0', 'POST', '/api/attempts', dest='empty'))
    rows.append(line(start + 210, '10.1.1.4', 'GET', '/api/solutions/x', status=500, dest='empty'))
    for i in range(7):                                   # a crawler
        rows.append(line(start + 300 + i, '10.9.9.9', 'GET', '/papers', ua='Mozilla/5.0 (compatible; Googlebot/2.1)'))
    with open(os.path.join(caddy, 'quizspace.access.log'), 'w') as f:
        f.write('\n'.join(rows) + '\n')
    yesterday = today - datetime.timedelta(days=1)
    with open(os.path.join(root, 'daily', yesterday.isoformat() + '.json'), 'w') as f:
        json.dump({'date': yesterday.isoformat(), 'coverage': {'first': '00:00', 'last': '23:59', 'complete': True}, 'real_visitors': 1563,
                   'real_visitors_india': 1525, 'real_visitors_on_phones': 900, 'visitors_who_studied': 1046, 'page_views': 3073,
                   'study': {'practice_answers_saved': 74328, 'exam_saves': 768}, 'sources': {'direct': 1145, 'google.com': 63},
                   'countries': {'IN': 1525, 'US': 38}, 'real_visitors_by_hour': {'09': 100}, 'studying_by_hour': {'09': 60},
                   'landing_pages': {'/': 900}, 'top_pages': {'/': 1200}, 'page_fetches_that_never_ran_the_site': 12, 'requests': 250000,
                   'bot_requests': 8621, 'bots': {'Googlebot': 4000}, 'status': {'2xx': 240000, '5xx': 62},
                   'server_errors_by_path': {'/api/x': 62}}, f)
    monitor = os.path.join(tmp, 'data.json')
    with open(monitor, 'w') as f:
        json.dump({'history': {'fields': ['at', 'vps_cpu', 'oracle_cpu', 'requests', 'errors', 'p95_ms', 'db_conns', 'db_tps', 'in_progress'],
                               'points': [[start + 60, 5, None, 40, 0, 120, 9, 3, 0], [start + 120, 5, None, 310, 0, 890, 9, 3, 0],
                                          [start + 180, 5, None, 50, 0, 174, 9, 3, 0]]}}, f)
    database = {'day': today.isoformat(), 'accounts_total': 3451, 'signups': 4, 'signups_by_hour': {'09': 3, '10': 1},
                'signup_sources': [['auto: google.com', 2], ["a student's share link", 1]], 'signups_with_a_source_row': 3,
                'students_active': 12, 'papers_opened': 7, 'students_who_opened_a_paper': 5, 'papers_opened_by_hour': {'09': 7},
                'exams_submitted': 2, 'students_who_submitted_an_exam': 2, 'practice_sets_saved': 9, 'students_who_practised': 6,
                'video_solutions_played': 3, 'pdf_downloads': 1, 'share_links': {'view': 12, 'arrive': 3, 'signin': 1},
                'top_subjects': [['Mathematics for Data Science 2', 4], ['Statistics 1', 3]], 'top_exam_types': [['Quiz 2', 7]],
                'top_levels': [['Foundation', 7]]}
    psql = os.path.join(tmp, 'psql')
    with open(psql, 'w') as f:
        f.write('#!/bin/sh\ncase "$*" in *"site_numbers(\'%s\'::date)"*) cat "%s/db.json";; *) echo "no rows" >&2; exit 1;; esac\n'
                % (today.isoformat(), tmp))
    os.chmod(psql, 0o755)
    with open(os.path.join(tmp, 'db.json'), 'w') as f:
        json.dump(database, f)
    key = 'k' * 64
    with open(os.path.join(tmp, 'key'), 'w') as f:
        f.write(key + '\n')

    files_sock, relay_sock = os.path.join(tmp, 'files.sock'), os.path.join(tmp, 'relay.sock')
    port = free_port()
    base = dict(os.environ, PYTHONDONTWRITEBYTECODE='1')
    per_connection(files_sock, [sys.executable, os.path.join(HERE, 'qs-numbers-files.py')], dict(
        base, QS_LOG_ROOT=root, QS_LOG_CADDY_DIR=caddy, QS_NUMBERS_MONITOR=monitor,
        QS_NUMBERS_SUMMARY=os.path.join(REPO, 'deploy', 'vps', 'logs', 'qs-log-summary.py')))
    serve = subprocess.Popen([sys.executable, os.path.join(HERE, 'qs-numbers-serve.py')], stderr=subprocess.PIPE, env=dict(
        base, QS_NUMBERS_BIND='127.0.0.1', QS_NUMBERS_PORT=str(port), QS_NUMBERS_PEER='127.0.0.1', QS_NUMBERS_FILES_SOCKET=files_sock,
        QS_NUMBERS_PSQL=psql, CREDENTIALS_DIRECTORY=tmp))
    per_connection(relay_sock, [sys.executable, os.path.join(HERE, 'qs-numbers-relay.py')], dict(
        base, QS_NUMBERS_URL='http://127.0.0.1:%d' % port, CREDENTIALS_DIRECTORY=tmp))
    time.sleep(0.8)

    def tool(*args, **env):
        p = subprocess.run([sys.executable, os.path.join(HERE, 'qs-numbers'), *args], stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                           env=dict(base, QS_NUMBERS_SOCKET=relay_sock, QS_NUMBERS_OUTBOX=os.path.join(tmp, 'out'), **env))
        return p.returncode, p.stdout.decode()

    try:
        code, out = tool('check')
        check('the counts address answers through the relay', code == 0 and 'answers' in out, out)
        code, out = tool('today')
        check('today: the report is made', code == 0 and out.startswith('Quiz Space, today so far (%s %d' % (today.strftime('%a'), today.day)), out)
        check('today: five real visitors, the crawler apart', 'Real visitors: 5 (India 5, on phones 5)' in out and 'bots and scripts 7' in out, out)
        check('today: three studied, six answers saved, one exam save',
              'Visitors who studied: 3' in out and 'practice answers saved 6' in out and 'exam saves 1' in out, out)
        check('today: sources', 'chatgpt.com 1' in out and 'www.google.com 1' in out and 'direct 3' in out, out)
        check('today: database counts', 'New sign-ups: 4 (all accounts: 3,451)' in out and 'Papers opened: 7, by 5 students' in out
              and 'Exams submitted: 2, by 2 students' in out and 'Students active: 12' in out, out)
        check('today: sign-up sources with the ones without a row',
              "Sign-ups came from: google.com 2, a student's share link 1, no source row 1" in out, out)
        check('today: top subjects', '1. Mathematics for Data Science 2: 4' in out and '2. Statistics 1: 3' in out, out)
        check('today: server errors and speed', 'Server errors: 1 (/api/solutions/x 1)' in out and 'within 174 ms' in out
              and 'slowest minute was 890 ms at 00:02, a minute with 310 requests' in out and 'Busiest minute: 310 requests at 00:02' in out, out)
        check('today: share links', 'Share links: 12 opened, 3 arrivals on the site, 1 sign-in' in out, out)
        code, out = tool('yesterday')
        check('yesterday: the nightly file, and the database half says it failed without hiding the first half',
              code == 0 and 'Real visitors: 1,563 (India 1,525, on phones 900)' in out and 'the whole day' in out
              and 'Not available: the database counts could not be read.' in out, out)
        code, out = tool('week')
        check('week: one line a day, today marked', code == 0 and '(today so far): visitors 5 (studied 3), sign-ups 4' in out
              and out.count('\n') >= 8, out)
        code, out = tool((today + datetime.timedelta(days=1)).isoformat())
        check('a day that has not come is refused', code == 2, out)
        code, out = tool('today', '--send', JARVIS_HERMES=shutil.which('true'))
        check('--send: says it went, with a copy', code == 0 and out.startswith('SENT:') and '[SILENT]' in out and '  | Real visitors: 5' in out, out)
        code, out = tool('today', '--send', JARVIS_HERMES=shutil.which('false'))
        check('--send that fails: hands over the file', code == 3 and out.startswith('NOT SENT.') and os.path.isdir(os.path.join(tmp, 'out')), out)

        import urllib.error
        import urllib.request

        def get(path, token=None):
            request = urllib.request.Request('http://127.0.0.1:%d%s' % (port, path), headers={'Authorization': 'Bearer ' + token} if token else {})
            try:
                with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=20) as r:
                    return r.status, json.loads(r.read())
            except urllib.error.HTTPError as e:
                return e.code, json.loads(e.read())
        check('no key: refused', get('/v1/day?date=' + today.isoformat())[0] == 401)
        check('wrong key: refused', get('/v1/day?date=' + today.isoformat(), 'x' * 64)[0] == 401)
        check('a bad date: refused', get('/v1/day?date=2026-11-16%27;drop', key)[0] == 400)
        check('more than 31 days: refused', get('/v1/days?from=2026-01-01&to=%s' % today.isoformat(), key)[0] == 400)
        check('any other address: nothing there', get('/v1/users', key)[0] == 404)
        subprocess.run([sys.executable, '-c', 'import socket,sys\ns=socket.socket(socket.AF_UNIX);s.connect(sys.argv[1]);'
                        's.sendall(b"day 2026-11-16; rm -rf /\\n");s.shutdown(1);d=s.recv(999);sys.exit(0 if b"bad request" in d else 1)', relay_sock],
                       check=False).returncode == 0 or failures.append('the relay refuses a line it does not know')
        print('ok    the relay refuses a line it does not know' if 'the relay refuses a line it does not know' not in failures else
              'FAIL  the relay refuses a line it does not know')
    finally:
        serve.terminate()
    print('\n%s' % ('ALL PASSED' if not failures else '%d FAILED: %s' % (len(failures), '; '.join(failures))))
    return 1 if failures else 0


if __name__ == '__main__':
    sys.exit(main())
