#!/usr/bin/env python3
"""Draws every PYQ paper's PDF ahead of any download, so no student waits for a paper to be drawn and a rush of
downloads costs the server milliseconds each (src/app/api/pdf-prepare). Run on the Hostinger server as root:

    make-all.py <release folder> [--copies 6] [--limit N]

It starts <copies> extra copies of the app from <release folder> on ports 3190 and up, listening on 127.0.0.1 only and
not in Caddy (no visitor reaches them), in their own slice qs-pdf.slice. They may use every core nothing else is using,
but the copies serving visitors and the other sites on this machine come first (CPUWeight 20 against their 100), and
together they never hold more than 8 GB, so a copy serving visitors can never be the one that runs out of memory. Each
extra copy draws one paper at a time in its own Chromium, with PDF_STRICT_IMAGES=1: a copy with a picture missing is
refused and the paper tried again later, three times in all.

The copies go to the folder every copy of the app reads (PDF_CACHE_DIR, /srv/quizspace/shared/pdf-cache). A paper
already drawn with the same content is left as it is, so the run can be stopped and started again at any time. At the
end the folder is copied to the Oracle machine, whose two copies keep their own, and the extra copies are stopped.

Progress: /var/lib/quizspace-pdf/progress.json, and the journal of the unit it runs in.
"""

import hashlib
import json
import os
import queue
import shutil
import signal
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request

FIRST_PORT = 3190
SLICE = 'qs-pdf.slice'
SLICE_FILE = f'/run/systemd/system/{SLICE}'
CACHE = '/srv/quizspace/shared/pdf-cache'
STATE = '/var/lib/quizspace-pdf'
TRIES = 3
ORACLE = 'root@10.66.0.2'
ORACLE_KEY = '/root/.ssh/quizspace_oracle_deploy'

stopping = threading.Event()
lock = threading.Lock()
counts = {'made': 0, 'already': 0, 'no-pdf': 0, 'no-questions': 0, 'failed': 0}
problems: list[dict] = []
seconds: list[float] = []


def say(*parts: object) -> None:
    print(time.strftime('%H:%M:%S'), *parts, flush=True)


def print_key(release: str) -> str:
    """The key the print page and /api/pdf-prepare ask for (printKey() in src/lib/pdf/render.ts), from the settings
    file this release runs with. Never printed."""
    settings = os.path.realpath(os.path.join(release, '.env.local'))
    with open(settings) as f:
        for line in f:
            name, _, value = line.strip().partition('=')
            if name == 'SUPABASE_SERVICE_ROLE_KEY':
                value = value.strip().strip('"').strip("'")
                return hashlib.sha256(f'quizspace-pdf-print:{value}'.encode()).hexdigest()[:40]
    raise SystemExit(f'SUPABASE_SERVICE_ROLE_KEY is not in {settings}')


def call(port: int, method: str, path: str, key: str, timeout: float) -> tuple[int, dict]:
    request = urllib.request.Request(f'http://127.0.0.1:{port}{path}', method=method, headers={'x-pdf-key': key})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status, json.loads(response.read() or b'{}')
    except urllib.error.HTTPError as error:
        try:
            return error.code, json.loads(error.read() or b'{}')
        except ValueError:
            return error.code, {}


def ready(port: int, wait: float) -> bool:
    end = time.time() + wait
    while time.time() < end and not stopping.is_set():
        try:
            with urllib.request.urlopen(f'http://127.0.0.1:{port}/robots.txt', timeout=5) as response:
                if response.status == 200:
                    return True
        except OSError:
            pass
        time.sleep(2)
    return False


def start_copies(release: str, ports: list[int]) -> None:
    with open(SLICE_FILE, 'w') as f:
        f.write('[Unit]\nDescription=Quiz Space: drawing every paper\'s PDF (deploy/vps/pdf/make-all.py)\n\n'
                '[Slice]\nCPUWeight=20\nMemoryMax=8G\n')
    subprocess.run(['systemctl', 'daemon-reload'], check=True)
    for port in ports:
        unit = f'qs-pdf-copy-{port}'
        subprocess.run(['systemctl', 'stop', unit], capture_output=True)
        subprocess.run(['systemctl', 'reset-failed', unit], capture_output=True)
        subprocess.run([
            'systemd-run', f'--unit={unit}', f'--slice={SLICE}', '--collect', '--quiet',
            '-p', 'User=quiz', '-p', 'Group=quiz', '-p', f'WorkingDirectory={release}',
            '-p', 'Environment=NODE_ENV=production', '-p', 'Environment=HOME=/srv/quizspace',
            '-p', 'Environment=NODE_OPTIONS=--max-old-space-size=2048', '-p', 'Environment=PDF_STRICT_IMAGES=1',
            '-p', 'Nice=10', '-p', 'NoNewPrivileges=yes', '-p', 'PrivateTmp=yes', '-p', 'ProtectSystem=full',
            '-p', 'ProtectHome=yes', '-p', 'ReadWritePaths=/srv/quizspace', '-p', 'LimitNOFILE=65535',
            '-p', 'Restart=on-failure', '-p', 'RestartSec=3',
            '/usr/bin/node', 'node_modules/next/dist/bin/next', 'start', '-p', str(port), '-H', '127.0.0.1',
        ], check=True)
    for port in ports:
        if not ready(port, 120):
            raise SystemExit(f'the copy on port {port} did not start (journalctl -u qs-pdf-copy-{port})')
    say(f'{len(ports)} copies ready on ports {ports[0]}-{ports[-1]}')


def stop_copies(ports: list[int]) -> None:
    for port in ports:
        subprocess.run(['systemctl', 'stop', f'qs-pdf-copy-{port}'], capture_output=True)
    if os.path.exists(SLICE_FILE):
        os.remove(SLICE_FILE)
    subprocess.run(['systemctl', 'daemon-reload'], capture_output=True)


def write_progress(total: int, started: float, finished: bool = False) -> None:
    with lock:
        done = sum(counts.values())
        rate = done / max(time.time() - started, 1)
        drawn = sorted(seconds)
        state = {
            'at': time.strftime('%Y-%m-%dT%H:%M:%S%z'),
            'finished': finished,
            'papers': total,
            'done': done,
            **counts,
            'papers_per_minute': round(rate * 60, 1),
            'eta_minutes': None if finished or not rate else round((total - done) / rate / 60),
            'draw_seconds_median': drawn[len(drawn) // 2] if drawn else None,
            'problems': problems[-30:],
        }
    os.makedirs(STATE, exist_ok=True)
    with open(f'{STATE}/progress.json.part', 'w') as f:
        json.dump(state, f, indent=2)
    os.replace(f'{STATE}/progress.json.part', f'{STATE}/progress.json')


def worker(port: int, key: str, jobs: 'queue.Queue[tuple[str, int]]', total: int, started: float) -> None:
    while not stopping.is_set():
        try:
            set_id, attempt = jobs.get(timeout=1)
        except queue.Empty:
            return
        try:
            status, body = call(port, 'POST', f'/api/pdf-prepare/{set_id}', key, timeout=240)
        except OSError as error:  # the copy restarting, or a draw past four minutes
            status, body = 0, {'result': 'failed', 'error': f'{type(error).__name__}: {error}'}
            ready(port, 120)
        result = body.get('result', 'failed')
        if result == 'failed' or status >= 500 or status == 0:
            if attempt < TRIES:
                jobs.put((set_id, attempt + 1))
            else:
                with lock:
                    counts['failed'] += 1
                    problems.append({'setId': set_id, 'status': status, 'error': body.get('error', '')[:300]})
                say('FAILED', set_id, status, body.get('error', '')[:200])
        else:
            with lock:
                counts[result] = counts.get(result, 0) + 1
                if result == 'made':
                    seconds.append(round(body.get('ms', 0) / 1000, 1))
        write_progress(total, started)
        jobs.task_done()


def copy_to_oracle() -> None:
    ssh = f'ssh -i {ORACLE_KEY} -o BatchMode=yes'
    done = subprocess.run(['rsync', '-a', '--ignore-existing', '--exclude=*.tmp', '-e', ssh, f'{CACHE}/',
                           f'{ORACLE}:{CACHE}/'], capture_output=True, text=True)
    if done.returncode != 0:
        say('copy to Oracle FAILED:', done.stderr.strip()[:300])
        return
    subprocess.run(['ssh', '-i', ORACLE_KEY, '-o', 'BatchMode=yes', ORACLE, f'chown -R quiz:quiz {CACHE}'], check=False)
    count = subprocess.run(['ssh', '-i', ORACLE_KEY, '-o', 'BatchMode=yes', ORACLE, f'ls {CACHE} | grep -c "\\.pdf$"'],
                           capture_output=True, text=True).stdout.strip()
    say(f'copied to Oracle: {count} PDFs there now')


def main() -> int:
    args = sys.argv[1:]
    if not args or not os.path.isdir(os.path.join(args[0], '.next')):
        raise SystemExit(__doc__)
    release = os.path.abspath(args[0])
    copies = int(args[args.index('--copies') + 1]) if '--copies' in args else 6
    limit = int(args[args.index('--limit') + 1]) if '--limit' in args else None
    if os.geteuid() != 0:
        raise SystemExit('run as root')
    key = print_key(release)
    ports = list(range(FIRST_PORT, FIRST_PORT + copies))
    signal.signal(signal.SIGTERM, lambda *_: stopping.set())
    signal.signal(signal.SIGINT, lambda *_: stopping.set())
    os.makedirs(CACHE, exist_ok=True)
    shutil.chown(CACHE, 'quiz', 'quiz')
    try:
        start_copies(release, ports)
        status, body = call(ports[0], 'GET', '/api/pdf-prepare', key, timeout=120)
        if status != 200:
            raise SystemExit(f'could not list the papers ({status})')
        set_ids = body['setIds'][:limit] if limit else body['setIds']
        say(f'{len(set_ids)} papers to draw, {copies} at a time, from {os.path.basename(release)}')
        jobs: 'queue.Queue[tuple[str, int]]' = queue.Queue()
        for set_id in set_ids:
            jobs.put((set_id, 1))
        started = time.time()
        write_progress(len(set_ids), started)
        threads = [threading.Thread(target=worker, args=(port, key, jobs, len(set_ids), started), daemon=True)
                   for port in ports]
        for thread in threads:
            thread.start()
        last = 0.0
        while any(thread.is_alive() for thread in threads):
            time.sleep(5)
            if time.time() - last > 300:
                last = time.time()
                with lock:
                    say(f'{sum(counts.values())}/{len(set_ids)}', json.dumps(counts))
        write_progress(len(set_ids), started, finished=not stopping.is_set())
        say('done' if not stopping.is_set() else 'stopped', json.dumps(counts),
            f'in {round((time.time() - started) / 60)} min')
    finally:
        stop_copies(ports)
    if not stopping.is_set():
        copy_to_oracle()
    return 1 if counts['failed'] else 0


if __name__ == '__main__':
    sys.exit(main())
