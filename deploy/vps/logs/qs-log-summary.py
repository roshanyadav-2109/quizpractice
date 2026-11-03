#!/usr/bin/env python3
"""One small file per day of what the access logs say about quizspacee.com (docs/server-logs.md): who came, from where, and what
they did. Runs on the Hostinger server every night at 00:40 IST for the day before (qs-log-summary.timer), reading the archive
qs-log-archive keeps and Caddy's own files. It holds counts only: no addresses, no accounts.

    qs-log-summary               yesterday (IST)
    qs-log-summary 2026-11-03    that day; --print shows it instead of writing it

Written to <archive>/daily/<date>.json, and one line per day in <archive>/daily/days.csv.

How a visit is told from a bot. A visitor is one connection (a phone's changing IPv6 address counts by its /64 network) with one
browser. It counts as a real visitor when its browser ran the site: every page asks /api/me as it starts, and bots that only fetch
pages never do. Bots, crawlers and link previews are counted apart. One student on a phone and a laptop counts twice, and a
whole college behind one address with one browser counts once, so the visitor numbers are close, not exact; the database knows
the signed-in students exactly.
"""

import collections
import datetime
import glob
import gzip
import ipaddress
import json
import os
import re
import sys
from urllib.parse import parse_qs, urlsplit

ROOT = os.environ.get('QS_LOG_ROOT', '/var/lib/quizspace-logs')
CADDY_DIR = os.environ.get('QS_LOG_CADDY_DIR', '/var/lib/caddy/logs')
IST = datetime.timezone(datetime.timedelta(hours=5, minutes=30))
SITE = 'quizspacee.com'

BOT = re.compile(r'bot\b|bot/|crawl|spider|slurp|preview|headless|python|curl|wget|httpclient|go-http|axios|node-fetch|okhttp|'
                 r'java/|scrapy|ahrefs|semrush|facebookexternalhit|whatsapp|telegram|discord|monitor|uptime|lighthouse|'
                 r'pagespeed|bytespider|petal|yandex|baidu|gptbot|chatgpt-user|oai-searchbot|claude|perplexity', re.I)
NAMED_BOTS = ('Googlebot', 'bingbot', 'GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-User', 'PerplexityBot',
              'Perplexity-User', 'Applebot', 'YandexBot', 'Bytespider', 'AhrefsBot', 'SemrushBot', 'facebookexternalhit',
              'WhatsApp', 'TelegramBot')
# What a signed-in student does, by the app's own calls (the method each route answers: src/app/api/*/route.ts).
ACTIONS = (
    ('practice_answers_saved', 'PUT', '/api/learning-progress'),
    ('exam_saves', 'POST', '/api/attempts'),
    ('solutions_opened', 'GET', '/api/solutions/'),
    ('video_solutions_played', 'POST', '/api/video'),
    ('mistakes_reviewed', 'POST', '/api/reviews'),
    ('code_runs', 'POST', '/api/code/'),
    ('music_reports', 'POST', '/api/music/played'),
    ('music_searches', 'GET', '/api/music/search'),
)
RAN = ('/api/me', '/api/learning-progress', '/api/attempts', '/api/music/', '/api/solutions/')
ID = re.compile(r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', re.I)
ROLLED = re.compile(r'-(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d+)(?:-[a-z]+)?\.log(?:\.gz)?$')


def rolled_at(name: str) -> datetime.datetime | None:
    """When Caddy closed a file, from its name (UTC): quizspace.access-2026-11-03T09-31-03.536-size.log.gz."""
    m = ROLLED.search(name)
    if not m:
        return None
    return datetime.datetime.strptime(m.group(1), '%Y-%m-%dT%H-%M-%S.%f').replace(tzinfo=datetime.timezone.utc)


def files_for(log: str, start: datetime.datetime, end: datetime.datetime) -> list[str]:
    """The files holding [start, end) of one log, oldest first: a closed file holds what came after the one closed before it."""
    seen, closed = set(), []
    for path in glob.glob(os.path.join(ROOT, 'caddy', log + '-*')) + glob.glob(os.path.join(CADDY_DIR, log + '-*')):
        try:
            st = os.stat(path)
        except FileNotFoundError:
            continue
        at = rolled_at(os.path.basename(path))
        if at is None or (st.st_dev, st.st_ino) in seen:
            continue
        seen.add((st.st_dev, st.st_ino))
        closed.append((at, path))
    closed.sort()
    out = []
    for at, path in closed:
        if at < start:
            continue
        out.append(path)
        if at >= end:
            return out
    live = os.path.join(CADDY_DIR, log + '.log')
    if os.path.exists(live):
        out.append(live)
    return out


def lines(paths: list[str], start: float, end: float):
    for path in paths:
        opener = gzip.open if path.endswith('.gz') else open
        try:
            with opener(path, 'rt', errors='replace') as f:
                for line in f:
                    try:
                        e = json.loads(line)
                    except ValueError:
                        continue
                    ts = e.get('ts')
                    if isinstance(ts, (int, float)) and start <= ts < end:
                        yield e
        except (OSError, EOFError):
            continue


def head(h: dict, name: str) -> str:
    v = h.get(name)
    return v[0] if isinstance(v, list) and v else ''


def network(ip: str) -> str:
    try:
        a = ipaddress.ip_address(ip)
    except ValueError:
        return ip
    return str(ipaddress.ip_network(f'{ip}/64', strict=False)) if a.version == 6 else ip


def source_of(uri: str, referer: str) -> str | None:
    """Where a page view came from: its utm_source (ChatGPT adds utm_source=chatgpt.com and sends no referrer), else the
    referring site, else None (typed, bookmarked, an app)."""
    q = parse_qs(urlsplit(uri).query)
    for key in ('utm_source', 'ref'):
        if q.get(key):
            return q[key][0].lower()[:60]
    host = urlsplit(referer).hostname or ''
    if host and host != SITE and not host.endswith('.' + SITE):
        return host.lower()[:60]
    return None


def summarise(day: datetime.date) -> dict:
    start = datetime.datetime.combine(day, datetime.time(), IST)
    end = start + datetime.timedelta(days=1)
    s, e_ = start.timestamp(), end.timestamp()
    paths = files_for('quizspace.access', start.astimezone(datetime.timezone.utc), end.astimezone(datetime.timezone.utc))

    visitors: dict[str, dict] = {}
    status = collections.Counter()
    errors = collections.Counter()
    bots = collections.Counter()
    hours_lines = collections.Counter()
    requests = bot_requests = 0
    first_ts = last_ts = None
    for e in lines(paths, s, e_):
        r = e.get('request') or {}
        h = r.get('headers') or {}
        if (r.get('host') or '').lower() not in (SITE, 'www.' + SITE):
            continue
        ts = e['ts']
        first_ts = ts if first_ts is None else min(first_ts, ts)
        last_ts = ts if last_ts is None else max(last_ts, ts)
        hours_lines[datetime.datetime.fromtimestamp(ts, IST).hour] += 1
        requests += 1
        code = int(e.get('status') or 0)
        status[f'{code // 100}xx'] += 1
        uri = r.get('uri') or ''
        path = uri.split('?')[0]
        if code >= 500:
            errors[ID.sub(':id', path)[:80]] += 1
        ua = head(h, 'User-Agent')
        if not ua.startswith('Mozilla/') or BOT.search(ua):
            bot_requests += 1
            name = next((b for b in NAMED_BOTS if b.lower() in ua.lower()), 'other bots and scripts')
            bots[name] += 1
            continue
        who = network(e.get('client') or r.get('client_ip') or r.get('remote_ip') or '') + '|' + ua
        v = visitors.get(who)
        if v is None:
            v = visitors[who] = {'ran': False, 'pages': [], 'source': None, 'country': head(h, 'Cf-Ipcountry') or '?',
                                 'phone': bool(re.search(r'Mobile|Android|iPhone', ua)), 'hours': set(), 'acts': collections.Counter()}
        v['hours'].add(datetime.datetime.fromtimestamp(ts, IST).hour)
        method = r.get('method') or ''
        if path.startswith(RAN) and code < 400:
            v['ran'] = True
        if path.startswith('/api/'):
            for name, m, prefix in ACTIONS:
                if path.startswith(prefix) and m == method and code < 400:
                    v['acts'][name] += 1
            continue
        if path.startswith(('/_next/', '/csp-report')) or '.' in path.rsplit('/', 1)[-1]:
            continue
        if head(h, 'Sec-Fetch-Dest') not in ('', 'document') or method != 'GET':
            continue
        if head(h, 'Sec-Purpose') or head(h, 'Purpose'):
            continue  # a prefetch the browser made in case of a click, not a view
        v['pages'].append(ID.sub(':id', path)[:100])
        if v['source'] is None:
            v['source'] = source_of(uri, head(h, 'Referer')) or ('direct' if len(v['pages']) == 1 else None)

    real = [v for v in visitors.values() if v['ran']]
    studied = [v for v in real if v['acts']]
    acts = collections.Counter()
    for v in real:
        acts.update(v['acts'])
    sources = collections.Counter((v['source'] or 'direct') for v in real)
    covered = sorted(hours_lines)
    return {
        'date': day.isoformat(),
        'timezone': 'IST',
        'coverage': {
            'first': datetime.datetime.fromtimestamp(first_ts, IST).strftime('%H:%M') if first_ts else None,
            'last': datetime.datetime.fromtimestamp(last_ts, IST).strftime('%H:%M') if last_ts else None,
            'hours_without_any_line': [hr for hr in range(24) if hr not in hours_lines],
            'complete': bool(first_ts and first_ts - s < 900 and e_ - last_ts < 900 and len(covered) == 24),
            'files_read': len(paths),
        },
        'real_visitors': len(real),
        'real_visitors_india': sum(1 for v in real if v['country'] == 'IN'),
        'real_visitors_on_phones': sum(1 for v in real if v['phone']),
        'visitors_who_studied': len(studied),
        'page_views': sum(len(v['pages']) for v in real),
        'study': dict(acts.most_common()),
        'sources': dict(sources.most_common(30)),
        'countries': dict(collections.Counter(v['country'] for v in real).most_common(15)),
        'real_visitors_by_hour': {f'{hr:02d}': sum(1 for v in real if hr in v['hours']) for hr in range(24)},
        'studying_by_hour': {f'{hr:02d}': sum(1 for v in studied if hr in v['hours']) for hr in range(24)},
        'landing_pages': dict(collections.Counter(v['pages'][0] for v in real if v['pages']).most_common(20)),
        'top_pages': dict(collections.Counter(p for v in real for p in v['pages']).most_common(20)),
        'page_fetches_that_never_ran_the_site': sum(1 for v in visitors.values() if not v['ran'] and v['pages']),
        'requests': requests,
        'bot_requests': bot_requests,
        'bots': dict(bots.most_common(20)),
        'status': dict(sorted(status.items())),
        'server_errors_by_path': dict(errors.most_common(15)),
    }


CSV_COLUMNS = ('date', 'complete', 'real_visitors', 'real_visitors_india', 'visitors_who_studied', 'page_views',
               'practice_answers_saved', 'exam_saves', 'from_chatgpt', 'from_google', 'direct', 'bot_requests', 'server_errors')


def csv_row(d: dict) -> list[str]:
    src = d['sources']
    return [d['date'], 'yes' if d['coverage']['complete'] else 'partial', str(d['real_visitors']), str(d['real_visitors_india']),
            str(d['visitors_who_studied']), str(d['page_views']), str(d['study'].get('practice_answers_saved', 0)),
            str(d['study'].get('exam_saves', 0)), str(sum(n for k, n in src.items() if 'chatgpt' in k or 'openai' in k)),
            str(sum(n for k, n in src.items() if 'google.' in k and 'groups.' not in k)), str(src.get('direct', 0)),
            str(d['bot_requests']), str(d['status'].get('5xx', 0))]


def write(d: dict) -> None:
    folder = os.path.join(ROOT, 'daily')
    os.makedirs(folder, mode=0o750, exist_ok=True)
    path = os.path.join(folder, d['date'] + '.json')
    with open(path + '.part', 'w') as f:
        json.dump(d, f, indent=1)
    os.replace(path + '.part', path)
    rows = {}
    table = os.path.join(folder, 'days.csv')
    if os.path.exists(table):
        with open(table) as f:
            for line in f.read().splitlines()[1:]:
                if line:
                    rows[line.split(',', 1)[0]] = line
    rows[d['date']] = ','.join(csv_row(d))
    with open(table + '.part', 'w') as f:
        f.write(','.join(CSV_COLUMNS) + '\n' + '\n'.join(rows[k] for k in sorted(rows)) + '\n')
    os.replace(table + '.part', table)


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    day = (datetime.date.fromisoformat(args[0]) if args
           else datetime.datetime.now(IST).date() - datetime.timedelta(days=1))
    d = summarise(day)
    if '--print' in sys.argv:
        print(json.dumps(d, indent=1))
    else:
        write(d)
        print(f"{d['date']}: {d['real_visitors']} real visitors, {d['visitors_who_studied']} studied, "
              f"coverage {d['coverage']['first']}-{d['coverage']['last']} IST ({'complete' if d['coverage']['complete'] else 'partial'})")
    return 0


if __name__ == '__main__':
    sys.exit(main())
