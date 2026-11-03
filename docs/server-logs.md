# Server logs: 180 days

Since 3 November 2026 both servers keep their logs for 180 days. Before that, quizspacee.com's visit log lasted about 14 hours, the
database's container logs a day or two and the app's own messages 7 days on Hostinger. Set up by `deploy/vps/logs/install.sh`;
nothing that serves visitors was restarted or reconfigured to do it (Caddy, the app copies, fail2ban and the containers are as
they were).

## What is kept, where, for how long

| Log | Where | Kept by | Kept |
|---|---|---|---|
| quizspacee.com visits (every request: page, time, address, browser, referrer, status) | Hostinger `/var/lib/quizspace-logs/caddy/quizspace.access-*.log.gz` | qs-log-archive | 180 days |
| api.quizspacee.com (the database's address for browsers) | same folder, `api.access-*` | qs-log-archive | 180 days |
| meet.unknowniitians.com (Jitsi) | same folder, `meet.access-*` | qs-log-archive | 180 days |
| The newest few hours of each of these | `/var/lib/caddy/logs/` (Caddy's own; fail2ban reads the live file) | Caddy | as before |
| Containers: Oracle's database, Kong, login service, PostgREST; Hostinger's database standby and Jitsi | `/var/lib/quizspace-logs/docker/<container>/` on each server | qs-log-archive | 180 days |
| App copies' own messages, Caddy's, backups (WAL-G, dumps), cron, SSH, the system | the system journal, `journalctl` | journald (`/etc/systemd/journald.conf.d/60-quizspace-180-days.conf`) | 180 days |
| Text logs: syslog, auth.log (logins), fail2ban.log (bans), ufw, kern.log | `/var/log/` | logrotate | 26 weeks (was 4) |
| Login records (wtmp, btmp) | `/var/log/` | logrotate | 6 months (was 1) |
| A summary of each day (visitors, sources, study activity; counts only) | Hostinger `/var/lib/quizspace-logs/daily/<date>.json`, `days.csv` | qs-log-summary | not deleted (a few KB a day) |

Not kept here: the other projects' logs on the Hostinger server (`/var/log/caddy/`: the news site and IITM BS Students Corner) are
theirs and untouched; Cloudflare keeps no logs on the Free plan; the logs are not in the R2 backups.

## How it works

`qs-log-archive` (`deploy/vps/logs/qs-log-archive.py`) runs every minute on both servers (`qs-log-archive.timer`), as root at low
priority:

- **Caddy** closes and gzips a log every 50 MiB (about every 3-4 hours for quizspacee.com) and keeps only its newest 3. Each closed
  file is **hard-linked** into the archive 30 s after it appears: the same file on disk under a second name, so nothing is copied
  and no space is used twice, and it stays when Caddy deletes its own name. A file Caddy failed to gzip is gzipped here after 30
  minutes. A flood would have to fill three more 50 MiB files within about 90 seconds of one closing for that one to be missed.
- **Docker** keeps 3 files of 10-20 MB per container (Kong fills one a day). Each file Docker has closed (`<id>-json.log.1`, `.2`)
  is gzipped into the archive under the time of its first line, so a file renamed from `.1` to `.2` is not kept twice. The file
  Docker is still writing is archived when Docker closes it. **A container that is removed and created again (an upgrade) loses
  the file it was writing**, so save it first:
  `n=supabase-kong; mkdir -p /var/lib/quizspace-logs/docker/$n && gzip -c "$(docker inspect -f '{{.LogPath}}' $n)" > /var/lib/quizspace-logs/docker/$n/before-recreate-$(date -u +%Y-%m-%dT%H-%M-%SZ).log.gz`
- **Deleting**: each archived file goes 180 days after it was closed. Before that, the oldest go first if the archive grows past
  its cap (Hostinger 40 GB, Oracle 20 GB: `/etc/default/qs-log-archive`) or the disk has less than 20 GB (Hostinger) / 15 GB
  (Oracle) free. The last day is never deleted that way; a warning goes into `status.json` instead.
- `/var/lib/quizspace-logs/status.json`: when it last ran, what it kept and deleted, the archive's size, the oldest file, warnings.

The journal's limits are in `deploy/vps/logs/journald-hostinger.conf` (8 GB cap, 20 GB always free) and `journald-oracle.conf`
(16 GB cap, 15 GB free). `/etc/systemd/journald.conf` itself (7 days, 1 GB on Hostinger) is left as it was; the drop-in overrides it.

## Expected size

Measured on 3 November 2026 (about 180 people a day): quizspacee.com's visit log about 15 MB a day gzipped, the journal about
11 MB a day on Hostinger and 70 MB on Oracle, Kong about 20 MB a day before gzip. At 180 days: about 6 GB on Hostinger (356 GB
free) and 14 GB on Oracle (76 GB free). It grows for 6 months and then stays level, since a day is deleted for each day added;
more traffic raises that level, and the caps above hold it whatever happens.

## Reading them

```sh
# Visits of one day (times in the file names are UTC; each file holds what came after the one closed before it)
ls /var/lib/quizspace-logs/caddy/
zcat /var/lib/quizspace-logs/caddy/quizspace.access-2026-11-04T*.log.gz | grep '"uri":"/exam/' | head   # one JSON line per request (no jq on Hostinger)

# The summary of a day, or every day as a table
cat /var/lib/quizspace-logs/daily/2026-11-04.json
column -s, -t /var/lib/quizspace-logs/daily/days.csv
qs-log-summary 2026-11-04 --print        # build one again (the nightly run does yesterday at 00:40 IST)

# The database's container logs on Oracle
ls /var/lib/quizspace-logs/docker/supabase-kong/
zcat /var/lib/quizspace-logs/docker/supabase-auth/*.log.gz | jq -r .log | grep -i error | tail

# The app copies and the system, any day of the last 180
journalctl -u quizspace -u quizspace-b -u 'quizspace@*' --since 2026-11-04 --until 2026-11-05
journalctl --disk-usage
```

How the summary counts: a visitor is one connection (a phone's changing IPv6 address by its /64 network) with one browser; it is
a real visitor when its browser ran the site (every page asks `/api/me`), so bots and link previews that only fetch pages are
counted apart. A student on two devices counts twice and one college network with one browser once: close, not exact. The
database has the signed-in students exactly.

## Undo

```sh
systemctl disable --now qs-log-archive.timer qs-log-summary.timer      # (no summary timer on Oracle)
rm /etc/systemd/journald.conf.d/60-quizspace-180-days.conf && systemctl reload systemd-journald
cp -p /root/log-setup-backup-<time>/logrotate.d-<name> /etc/logrotate.d/<name>   # for each file copied there
rm -rf /var/lib/quizspace-logs      # only if the kept logs are no longer wanted
```

Backups of the files the setup changed: Hostinger `/root/log-setup-backup-20261103-180716`, Oracle
`/root/log-setup-backup-20261103-180829`.

## Privacy

The visit logs hold visitors' IP addresses and browsers, not names, passwords or cookies (Caddy leaves cookies and the
Authorization header out of its logs). Root on either server can read them. The privacy policy's retention clause (section 8:
kept only as long as needed for the service) covers keeping them for security and visitor counts.
