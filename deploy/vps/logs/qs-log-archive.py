#!/usr/bin/env python3
"""Keeps 180 days of the logs this server would otherwise throw away within hours or days (docs/server-logs.md).

Runs every minute (qs-log-archive.timer) on the Hostinger server and on the Oracle machine, as root, at low priority.

  - Caddy's access logs (Hostinger: quizspacee.com, api.quizspacee.com, meet.unknowniitians.com). Caddy closes and gzips a log
    every 50 MiB (20 MiB for meet) and keeps only the newest 3, some 10 hours of quizspacee.com. Each file Caddy has closed is
    hard-linked into the archive: nothing is copied and no disk is used twice, and the archive's link keeps the file after Caddy
    deletes its own. Caddy and its settings are not touched, and fail2ban goes on reading the live file. The logs of the other
    projects on the server (/var/log/caddy) are left alone.
  - Docker's container logs (Oracle: the database, Kong, the login service...; Hostinger: the database standby, Jitsi). Docker
    keeps 3 files of 10-20 MB per container, a day or two for Kong. Each file Docker has closed (<id>-json.log.1, .2) is gzipped
    into the archive, named after its first line's time, so a file Docker later renames from .1 to .2 is not kept twice.
  - Not here: the system journal (the app copies, Caddy's own messages, backups, cron...) keeps 180 days by itself
    (journald-*.conf), and the text logs in /var/log (logins, fail2ban, firewall) keep 26 weeks through logrotate (install.sh).

Every archived file is deleted 180 days after it was closed. Before that, the oldest go first whenever the archive is bigger than
QS_LOG_CAP_GB or the disk has less than QS_LOG_KEEP_FREE_GB free, so the logs can never fill the disk; the last day is never
deleted that way. What the last run did is in <archive>/status.json.

    qs-log-archive             keep what is new, then delete what is too old
    qs-log-archive --dry-run   only say what it would do
"""

import fcntl
import gzip
import json
import os
import shutil
import subprocess
import sys
import time

ROOT = os.environ.get('QS_LOG_ROOT', '/var/lib/quizspace-logs')
CADDY_DIR = os.environ.get('QS_LOG_CADDY_DIR', '/var/lib/caddy/logs')
CADDY_LOGS = ('quizspace.access', 'api.access', 'meet.access')
KEEP_DAYS = float(os.environ.get('QS_LOG_KEEP_DAYS', '180'))
CAP = float(os.environ.get('QS_LOG_CAP_GB', '40')) * 2**30
KEEP_FREE = float(os.environ.get('QS_LOG_KEEP_FREE_GB', '15')) * 2**30
# Caddy gzips a file the moment it closes it: a file is left alone for this long first, so it is taken whole.
SETTLED = 30
# A closed file Caddy has not gzipped after this long (it normally takes a second) is gzipped here instead.
STUCK = 1800
DAY = 86_400
DRY = '--dry-run' in sys.argv[1:]

warnings: list[str] = []


def say(*parts: object) -> None:
    print(*parts, flush=True)


def store(src: str, dst: str, mtime: float, compress: bool) -> None:
    """Copies src to dst (gzipped when `compress`), whole or not at all, with src's time."""
    os.makedirs(os.path.dirname(dst), mode=0o750, exist_ok=True)
    part = dst + '.part'
    with open(src, 'rb') as source:
        if compress:
            with gzip.open(part, 'wb', compresslevel=6) as out:
                shutil.copyfileobj(source, out, 1 << 20)
        else:
            with open(part, 'wb') as out:
                shutil.copyfileobj(source, out, 1 << 20)
    os.chmod(part, 0o640)
    os.utime(part, (mtime, mtime))
    os.replace(part, dst)


def keep_caddy() -> int:
    if not os.path.isdir(CADDY_DIR):
        return 0
    kept = 0
    now = time.time()
    for name in sorted(os.listdir(CADDY_DIR)):
        # The live files (quizspace.access.log) have no '-' after the name: only closed ones do.
        if not any(name.startswith(log + '-') for log in CADDY_LOGS):
            continue
        src = os.path.join(CADDY_DIR, name)
        try:
            st = os.stat(src)
        except FileNotFoundError:
            continue
        age = now - st.st_mtime
        if name.endswith('.log.gz') and age >= SETTLED:
            dst = os.path.join(ROOT, 'caddy', name)
            if os.path.exists(dst):
                continue
            kept += 1
            if DRY:
                say('would keep', name)
                continue
            os.makedirs(os.path.dirname(dst), mode=0o750, exist_ok=True)
            try:
                os.link(src, dst)
            except FileNotFoundError:
                kept -= 1
                continue
            except OSError:
                store(src, dst, st.st_mtime, compress=False)
            say('kept', name)
        elif name.endswith('.log') and age >= STUCK and not os.path.exists(src + '.gz'):
            dst = os.path.join(ROOT, 'caddy', name + '.gz')
            if os.path.exists(dst):
                continue
            kept += 1
            if DRY:
                say('would keep (gzipping it)', name)
                continue
            store(src, dst, st.st_mtime, compress=True)
            say('kept (Caddy had not gzipped it)', name)
    return kept


def first_time(path: str) -> str | None:
    """The time on a Docker log file's first line, e.g. 2026-11-02T12:15:04.015861557Z."""
    try:
        opener = gzip.open if path.endswith('.gz') else open
        with opener(path, 'rb') as f:
            line = f.readline(1 << 20)
        value = json.loads(line).get('time')
        return value if isinstance(value, str) and value[:4].isdigit() else None
    except (OSError, ValueError, EOFError):
        return None


def keep_docker() -> int:
    if not shutil.which('docker'):
        return 0
    try:
        ids = subprocess.run(['docker', 'ps', '-aq'], capture_output=True, text=True, timeout=60, check=True).stdout.split()
        if not ids:
            return 0
        rows = subprocess.run(['docker', 'inspect', '--format', '{{.Name}}\t{{.LogPath}}', *ids],
                              capture_output=True, text=True, timeout=60, check=True).stdout.splitlines()
    except (OSError, subprocess.SubprocessError) as error:
        warnings.append(f'docker: could not list the containers ({error})')
        return 0
    kept = 0
    for row in rows:
        name, _, path = row.partition('\t')
        name = name.strip().lstrip('/')
        if not name or not path.strip():
            continue
        folder, live = os.path.split(path.strip())
        try:
            names = sorted(os.listdir(folder))
        except OSError:
            continue
        for file in names:
            # Closed files only: <id>-json.log.1, .2 ... (and .1.gz ... when Docker compresses them itself).
            if not file.startswith(live + '.'):
                continue
            src = os.path.join(folder, file)
            try:
                st = os.stat(src)
            except FileNotFoundError:
                continue
            began = first_time(src)
            key = began.replace(':', '-') if began else f'closed-{int(st.st_mtime)}-{st.st_size}'
            dst = os.path.join(ROOT, 'docker', name, key + '.log.gz')
            if os.path.exists(dst):
                continue
            kept += 1
            if DRY:
                say('would keep', name, file)
                continue
            try:
                store(src, dst, st.st_mtime, compress=not file.endswith('.gz'))
            except FileNotFoundError:
                kept -= 1
                continue
            say('kept', name, key)
    return kept


def free_bytes() -> int:
    s = os.statvfs(ROOT)
    return s.f_bavail * s.f_frsize


def prune() -> tuple[int, list[tuple[float, int, str]]]:
    now = time.time()
    files: list[tuple[float, int, str]] = []
    for top in ('caddy', 'docker'):
        for folder, _, names in os.walk(os.path.join(ROOT, top)):
            for name in names:
                path = os.path.join(folder, name)
                try:
                    st = os.stat(path)
                except FileNotFoundError:
                    continue
                if name.endswith('.part'):
                    # Left by a run that was stopped half-way: the next run takes the file again.
                    if now - st.st_mtime > 3600 and not DRY:
                        os.remove(path)
                    continue
                files.append((st.st_mtime, st.st_size, path))
    files.sort()
    deleted = 0

    def drop(entry: tuple[float, int, str], why: str) -> None:
        nonlocal deleted
        deleted += 1
        if DRY:
            say(f'would delete ({why})', os.path.relpath(entry[2], ROOT))
        else:
            try:
                os.remove(entry[2])
            except FileNotFoundError:
                pass

    cutoff = now - KEEP_DAYS * DAY
    while files and files[0][0] < cutoff:
        drop(files.pop(0), f'older than {KEEP_DAYS:g} days')
    total = sum(size for _, size, _ in files)
    while files and (total > CAP or free_bytes() < KEEP_FREE) and files[0][0] < now - DAY:
        entry = files.pop(0)
        total -= entry[1]
        drop(entry, 'archive over its cap' if total + entry[1] > CAP else 'disk low on space')
    if total > CAP or free_bytes() < KEEP_FREE:
        warnings.append('archive over its cap or disk low on space, with only the last day left')
    return deleted, files


def main() -> int:
    os.makedirs(ROOT, mode=0o750, exist_ok=True)
    lock = open(os.path.join(ROOT, '.lock'), 'w')
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        return 0  # the previous run is still going
    failed = False
    kept = {}
    for what, step in (('caddy', keep_caddy), ('docker', keep_docker)):
        try:
            kept[what] = step()
        except Exception as error:  # one part failing must not stop the others
            failed = True
            kept[what] = 0
            warnings.append(f'{what}: {type(error).__name__}: {error}')
    try:
        deleted, files = prune()
    except Exception as error:
        failed = True
        deleted, files = 0, []
        warnings.append(f'prune: {type(error).__name__}: {error}')
    status = {
        'at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
        'kept_now': kept,
        'deleted_now': deleted,
        'files': len(files),
        'bytes': sum(size for _, size, _ in files),
        'oldest': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(files[0][0])) if files else None,
        'disk_free_bytes': free_bytes(),
        'keep_days': KEEP_DAYS,
        'cap_bytes': int(CAP),
        'warnings': warnings,
    }
    for line in warnings:
        say('warning:', line)
    if not DRY:
        part = os.path.join(ROOT, 'status.json.part')
        with open(part, 'w') as f:
            json.dump(status, f, indent=2)
        os.replace(part, os.path.join(ROOT, 'status.json'))
    else:
        say(json.dumps(status, indent=2))
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
