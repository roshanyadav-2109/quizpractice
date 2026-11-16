# Numbers on request: `qs-numbers`

The owner asks his assistant "how many students today" and gets the figures at that moment. Nothing here runs on a schedule and
nothing is sent unless he asks. The assistant lives on the Oracle machine and has no login to the Quiz Space machine or its
database; this gives it one thing only: counts.

## The path

```
assistant (Oracle, user hermes)
   |  qs-numbers today            /usr/local/bin/qs-numbers            prints the report; adds nothing up except a week's totals
   v
local socket /run/qs-numbers/relay.sock   (group hermes)
   |  qs-numbers-relay            one run per request; holds the key; may talk to 10.66.0.1 only
   v
private link (WireGuard, 10.66.0.2 -> 10.66.0.1:9391)
   |  qs-numbers.service          Hostinger; user qsnumbers; may talk to 10.66.0.2 only
   |-- /run/qs-numbers/files.sock      -> qs-numbers-files@   root, no network, read-only: the day's log summary
   `-- /run/qs-numbers/.s.PGSQL.5432   -> qs-numbers-db       passes to the database's local port; role qs_numbers
```

- **Counts only.** The log half is `qs-log-summary` itself (`deploy/vps/logs`): the nightly file for a past day, the same code run
  now for today. The database half is `public.site_numbers(day)` (migration 0081): one function, numbers only. No emails, ids,
  addresses or rows.
- **The assistant holds no key and has no route.** Its own network wall on Oracle (`/etc/hermes-guard.nft`) still refuses the
  private link to its user. It can only write a line to the relay's socket; the relay accepts three lines (`health`,
  `day <date>`, `days <from> <to>`) and holds the key.
- **The counts address answers one caller.** It listens on the private address only, checks the caller is 10.66.0.2 and the key,
  and systemd lets it talk to that address and nothing else: not the internet, not this machine's other services.
- **The database role can run one function.** `qs_numbers`: read-only, 15 s limit, 3 connections, no table rights.
- **Light.** Today's count reads today's log files once (kept for a minute); a past day reads one small file. One request at a
  time per day.

## What each figure means

Visitors, where they came from, pages, bots, errors: see the top of `deploy/vps/logs/qs-log-summary.py` (a real visitor is a
browser that ran the site; close, not exact). Speed is the backend dashboard's minute-by-minute record (last 24 hours): the 95th
percentile of the time to answer, per minute. Database figures are exact; their meaning is at the top of
`supabase/migrations/0081_site_numbers.sql`. A day is 00:00 to 24:00 IST.

## Files

| File | Where it runs | What |
|---|---|---|
| `qs-numbers-serve.py`, `qs-numbers.service` | Hostinger, `/srv/qs-numbers/` | the counts address, 10.66.0.1:9391 |
| `qs-numbers-files.py`, `qs-numbers-files.socket`, `qs-numbers-files@.service` | Hostinger | the log reader, one run per request |
| `qs-numbers-db.socket`, `qs-numbers-db.service` | Hostinger | local socket to the database's port |
| `qs-numbers-relay.py`, `qs-numbers-relay.socket`, `qs-numbers-relay@.service` | Oracle, `/usr/local/lib/qs-numbers/` | the relay that holds the key |
| `qs-numbers` | Oracle, `/usr/local/bin/` | the command: `today`, `yesterday`, a date, `week`, `days N`, `check`; `--send`, `--json` |
| `install.sh` | both | `install.sh hostinger`, then copy `/etc/qs-numbers/key` to Oracle, then `install.sh oracle` |
| `test.py` | anywhere | the whole path on one machine with made-up logs: `python3 deploy/numbers/test.py` |

Secrets, on the machines only: `/etc/qs-numbers/key` (both, root 600) and `/etc/qs-numbers/pgpass` (Hostinger, root 600).

## Install

```
scp -r deploy/numbers supabase/migrations/0081_site_numbers.sql root@hostinger:/root/qs-numbers-install/   # the .sql next to install.sh
ssh root@hostinger /root/qs-numbers-install/install.sh hostinger
ssh root@hostinger cat /etc/qs-numbers/key | ssh oracle 'sudo install -d -m 700 /etc/qs-numbers && sudo tee /etc/qs-numbers/key >/dev/null'
ssh oracle sudo /tmp/qs-numbers-install/install.sh oracle
```

What it changes on Hostinger: four client packages for the database (`postgresql-client`), a user `qsnumbers`, five units, one
firewall rule (`ufw`: 10.66.0.2 to 10.66.0.1 port 9391 on `wg0`), the function and the role in the database. On Oracle: two units,
two files. Nothing that serves visitors is restarted.

## Undo

Hostinger:
```
systemctl disable --now qs-numbers.service qs-numbers-files.socket qs-numbers-db.socket qs-numbers-db.service
rm /etc/systemd/system/qs-numbers* && systemctl daemon-reload
ufw delete allow in on wg0 from 10.66.0.2 to 10.66.0.1 port 9391 proto tcp
rm -rf /srv/qs-numbers /etc/qs-numbers && userdel qsnumbers
docker exec supabase-db psql -U supabase_admin -d postgres -c "drop function public.site_numbers(date); drop owned by qs_numbers; drop role qs_numbers"
```
Oracle:
```
systemctl disable --now qs-numbers-relay.socket && rm /etc/systemd/system/qs-numbers-relay* /usr/local/bin/qs-numbers
rm -rf /usr/local/lib/qs-numbers /etc/qs-numbers && systemctl daemon-reload
```
