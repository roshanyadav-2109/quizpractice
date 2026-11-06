#!/usr/bin/env python3
"""Hostinger, as root, once a minute (qs-monitor.timer): every figure the backend dashboard shows, into /srv/qs-monitor/www/data.json
(deploy/monitor/README.md). This machine's own, Caddy's per-copy load, the access log's new lines since the last run, the standby;
the Oracle machine's through the tunnel (oracle.sh). 24 hours of per-minute history are kept. Read-only everywhere."""
import json, os, subprocess, time, urllib.request

WWW = '/srv/qs-monitor/www'
STATE = '/srv/qs-monitor/state.json'
LOG = '/var/lib/caddy/logs/quizspace.access.log'
ORACLE = ['ssh', '-i', '/root/.ssh/quizspace_oracle_deploy', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5', 'root@10.66.0.2', 'bash -s']
HERE = os.path.dirname(os.path.abspath(__file__))
COPIES = [f'127.0.0.1:{p}' for p in range(3100, 3106)] + ['10.66.0.2:3100', '10.66.0.2:3101']


def sh(cmd, inp=None, timeout=20):
    try:
        return subprocess.run(cmd, input=inp, capture_output=True, text=True, timeout=timeout, shell=isinstance(cmd, str)).stdout.strip()
    except Exception:
        return ''


def cpu_pct(line, prev):
    """CPU busy % since the last run, from /proc/stat's first line; and the counters for the next run."""
    v = [int(x) for x in line.split()[1:]]
    idle, total = v[3] + v[4], sum(v)
    if not prev:
        return None, [idle, total]
    di, dt = idle - prev[0], total - prev[1]
    return (round(100 * (1 - di / dt), 1) if dt > 0 else None), [idle, total]


def mem_pct(total_kb, avail_kb):
    return round(100 * (1 - int(avail_kb) / int(total_kb)), 1)


state = json.load(open(STATE)) if os.path.exists(STATE) else {}
now = time.time()
out = {'at': int(now)}

# This machine.
vps_cpu, state['vps_cpu'] = cpu_pct(open('/proc/stat').readline(), state.get('vps_cpu'))
mi = dict(l.split(':', 1) for l in open('/proc/meminfo'))
st = os.statvfs('/')
out['vps'] = {'cpu': vps_cpu, 'cores': os.cpu_count(), 'mem': mem_pct(mi['MemTotal'].split()[0], mi['MemAvailable'].split()[0]),
              'mem_gb': round(int(mi['MemTotal'].split()[0]) / 2**20, 1), 'disk': round(100 * (1 - st.f_bavail / st.f_blocks), 1),
              'load': open('/proc/loadavg').read().split()[:3]}

# The copies: up (systemd / Oracle's answer) and requests in progress (Caddy).
try:
    ups = {u['address']: u for u in json.load(urllib.request.urlopen('http://localhost:2019/reverse_proxy/upstreams', timeout=3))}
except Exception:
    ups = {}
units = ['quizspace', 'quizspace-b'] + [f'quizspace@{p}' for p in range(3102, 3106)]
active = sh(['systemctl', 'is-active', *units]).split()

# The access log's lines since the last run (the offset is kept; a new file starts again from its beginning).
n = errors = client = 0
durations = []
try:
    ino = os.stat(LOG).st_ino
    # The first run starts at the end (no backlog); a new file (rotated) is read from its start.
    pos = state.get('log_pos', 0) if state.get('log_ino') == ino else (os.stat(LOG).st_size if 'log_ino' not in state else 0)
    with open(LOG, 'rb') as f:
        f.seek(pos)
        for raw in f:
            try:
                d = json.loads(raw)
            except Exception:
                continue
            n += 1
            s = d.get('status', 0)
            errors += s >= 500
            client += 400 <= s < 500
            durations.append(d.get('duration', 0))
        state['log_pos'], state['log_ino'] = f.tell(), ino
except FileNotFoundError:
    pass
durations.sort()
minutes = max((now - state.get('last_at', now - 60)) / 60, 1 / 60)
out['requests'] = {'per_min': round(n / minutes), 'errors_5xx': errors, 'errors_4xx': client,
                   'p50_ms': round(1000 * durations[len(durations) // 2]) if durations else 0,
                   'p95_ms': round(1000 * durations[int(len(durations) * 0.95)]) if durations else 0}

# The standby, and the banned addresses. On 2026-11-07 the standby here was promoted: the database itself moved to this machine,
# and there is no standby until one is made again (then on Oracle); 'none' says so, instead of reporting one that is down.
if sh("docker ps -aq --filter name=^supabase-standby$"):
    lag = sh("docker exec supabase-standby psql -U supabase_admin -d postgres -qAt -c "
             "\"select pg_is_in_recovery()::text || ' ' || coalesce(extract(epoch from now() - pg_last_xact_replay_timestamp())::int, -1)\"")
    out['standby'] = {'up': lag.startswith('true'), 'since_last_change_s': int(lag.split()[1]) if len(lag.split()) == 2 else None}
else:
    out['standby'] = {'up': False, 'none': True, 'since_last_change_s': None}
out['banned'] = sum(int(x) for x in sh("for j in quizspace-api quizspace-papers quizspace-trap; do fail2ban-client status $j | "
                                       "awk -F: '/Currently banned/ {print $2}'; done").split() if x.isdigit())
out['jitsi'] = sh("docker ps --filter name=jitsi --format '{{.Names}}'").count('jitsi')

# The database and its backups: on this machine since 2026-11-07 (the same container name and paths as on Oracle before, so the
# same script, run here; backups from R2 every 10 minutes only). Oracle: its machine figures and its two copies.
want_backups = now - state.get('backups_at', 0) > 600
script = open(os.path.join(HERE, 'oracle.sh')).read()
try:
    here = json.loads(sh(['bash', '-s'], inp=('BACKUPS=1 ' if want_backups else '') + 'bash -s <<"QS"\n' + script + '\nQS\n', timeout=30))
except Exception:
    here = {}
db = here.get('db') or {}
xacts = db.get('xacts')
db['tps'] = round((xacts - state['xacts']) / (minutes * 60), 1) if xacts and state.get('xacts') else None
state['xacts'] = xacts
if here.get('backups'):
    state['backups'], state['backups_at'] = here['backups'], now
raw = sh(ORACLE, inp='bash -s <<"QS"\n' + script + '\nQS\n', timeout=30)
try:
    o = json.loads(raw)
except Exception:
    o = None
if o:
    o_cpu, state['oracle_cpu'] = cpu_pct(o['cpu'], state.get('oracle_cpu'))
    total_kb, avail_kb = o['mem'].split()
    size, used = (int(x) for x in o['disk'].split())
    out['oracle'] = {'up': True, 'cpu': o_cpu, 'cores': 2, 'mem': mem_pct(total_kb, avail_kb), 'mem_gb': round(int(total_kb) / 2**20, 1),
                     'disk': round(100 * used / size, 1), 'load': o['load'].split(), 'containers': o['containers'],
                     'wal_waiting': here.get('wal_waiting'), 'wal_push': here.get('wal_push')}
    copies_up = {**{f'127.0.0.1:{3100 + i}': a == 'active' for i, a in enumerate(active)},
                 **{f'10.66.0.2:{p}': c == 200 for p, c in o['copies'].items()}}
else:
    out['oracle'] = {'up': False, 'wal_waiting': here.get('wal_waiting'), 'wal_push': here.get('wal_push')}
    copies_up = {f'127.0.0.1:{3100 + i}': a == 'active' for i, a in enumerate(active)}
out['db'] = db
out['backups'] = state.get('backups')
out['copies'] = [{'name': a, 'up': copies_up.get(a, False), 'in_progress': ups.get(a, {}).get('num_requests', 0),
                  'fails': ups.get(a, {}).get('fails', 0)} for a in COPIES]

# 24 hours of history, one point a minute.
point = [int(now), out['vps']['cpu'], out['oracle'].get('cpu'), out['requests']['per_min'], out['requests']['errors_5xx'],
         out['requests']['p95_ms'], sum((out['db'].get('conns') or {}).values()) if out['db'] else None, out['db'].get('tps'),
         sum(c['in_progress'] for c in out['copies'])]
hist = [p for p in state.get('history', []) if p[0] > now - 86400] + [point]
state['history'] = hist
out['history'] = {'fields': ['at', 'vps_cpu', 'oracle_cpu', 'requests', 'errors', 'p95_ms', 'db_conns', 'db_tps', 'in_progress'], 'points': hist}
state['last_at'] = now

os.makedirs(WWW, exist_ok=True)
json.dump(state, open(STATE + '.new', 'w'))
os.replace(STATE + '.new', STATE)
json.dump(out, open(os.path.join(WWW, 'data.json.new'), 'w'))
os.chmod(os.path.join(WWW, 'data.json.new'), 0o644)
os.replace(os.path.join(WWW, 'data.json.new'), os.path.join(WWW, 'data.json'))
