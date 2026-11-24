# Quiz Space's own Supabase

**Goal (owner, 2026-10-25):** stop paying for Supabase's cloud and run the same Supabase ourselves, on the machines we have (Oracle
first, Hostinger, Cloudflare R2), until a big VPS arrives; with no data lost, nobody signed out, nothing broken, every step
rehearsed before it is done for real. Setup files and exact steps: `deploy/supabase/` (its README).

**Status: MOVED on 2026-10-25 at 23:23 IST** (`move.sh go`, log `go-20261025-231752`, release `24e8d8d-selfhosted`). The cloud was
read-only from 23:18:57 to the switch at 23:23:39 (4 minutes 42 seconds); the copy matched it line for line and the cloud was unchanged
after it; every live test passed (a sign-in made on the cloud before the move accepted, seen by the site and renewed by ours). The
cloud project stays read-only and untouched as the undo. A first attempt at 23:01 stopped itself at the freeze and made the cloud
writable again within seconds (see "Things to know": the pooler).

**Moved to Hostinger on 2026-11-07 at 03:32 IST** (owner: "shift both database to vps then open the room for our agent"): the
standby on Hostinger was promoted and is the main database; see "The second move" below. Oracle keeps its old copy, stopped.

## What runs where

```
browser ──► Cloudflare ──► Hostinger Caddy ── api.quizspacee.com ──┐ (sign-in, the few calls a browser makes)
                                                                   ▼
site copies on Hostinger ──────── 127.0.0.1:8001 ──► Kong ──► GoTrue (sign-in) ─┐
site copies on Oracle ─────tunnel─ 10.66.0.1:8001 ──►      └─► PostgREST (data) ─┴─► PostgreSQL 17.6 (Hostinger)
                                   (qs-tunnel@8001)                                     │
                                                            Cloudflare R2: backups  ◄───┘ (WAL-G: any minute of 3 nights;
                                                                                           a portable dump every night, newest 3)
```

Port 8001, not 8000: Jitsi's web container has 127.0.0.1:8000 on Hostinger. There is no standby since the move (the standby became
the main database); a new one would be made on Oracle, following Hostinger.

- **The same Supabase.** Supabase's own open-source software (the official self-hosting setup), only the pieces the site uses, at
  the versions the cloud project ran: PostgreSQL 17.6.1.166, GoTrue v2.197.0. The site's code does not change how it talks to it.
- **The same foundation.** A fresh self-hosted database differs from a cloud project in many hidden settings (roles, permissions,
  extensions, internal hooks). `deploy/supabase/skeleton.sql` lists them all; after `parity.sql` it shows **no difference** from the
  cloud project.
- **Private by design.** The database, gateway and dashboard listen only on Hostinger's 127.0.0.1 (the gateway also on the tunnel,
  through qs-tunnel@8001, for Oracle's copies only). From the internet only `api.quizspacee.com/auth/v1/*` and `/rest/v1/*` exist,
  through Cloudflare (Caddy's origin lock); the dashboard is backend.quizspacee.com (Cloudflare Access, deploy/monitor/README.md) or
  `ssh -L 3010:127.0.0.1:3010 root@62.72.29.5`; the database itself `ssh -L 5432:127.0.0.1:5432 root@62.72.29.5`.
- **New keys.** Our backend has its own keys (made on Oracle, never on a laptop). The cloud project's public key is kept for
  checking only, so every session issued before the move stays valid until it renews (an hour at most), and renews on ours
  (see "Signed-in visitors" for the one exception).
  The sign-in cookie keeps its old name (`SUPABASE_AUTH_COOKIE` in `src/lib/env.ts`): a new address would otherwise rename it.
- **Google sign-in** uses Google's own button (`signInWithIdToken`): only the client ID is needed, no secret, no redirect address,
  so nothing changes in Google Cloud.

## Backups

| What | Where | How often | Kept | Restores to |
|---|---|---|---|---|
| Standby copy | none since 2026-11-07 (it became the main database on Hostinger) | - | - | - |
| WAL + full backups (WAL-G, encrypted) | R2 `quizspace-db-backups/wal-g` | WAL within ~1 min; full nightly 03:15 IST | newest 3 nights (14 until 2026-11-24) | any minute of those 3 nights |
| Portable dump (`pg_dump`, encrypted) | R2 `quizspace-db-backups/dumps` | nightly 04:00 IST | newest 3 (30 days until 2026-11-24) | any machine, any processor |
| The cloud's final state (encrypted) | R2 `quizspace-db-backups/cloud-final` | once, 2026-10-26 | until deleted by hand | the cloud project as it was at the move |

The backup jobs (qs-wal-push, qs-db-basebackup.timer, qs-db-dump.timer, `deploy/supabase/backup/`) run on Hostinger since
2026-11-07. The two encryption secrets (`WALG_LIBSODIUM_KEY`, `DUMP_PASSPHRASE`) are on Hostinger (`/srv/supabase/backup.env` and
`/root/quizspace-backup-keys.env`), on Oracle (`/srv/supabase/backup.env`) and in the laptop's `.env.local` (as `DB_BACKUP_WALG_LIBSODIUM_KEY`, `DB_BACKUP_DUMP_PASSPHRASE`):
**without them no backup can be read.** The dumps and the cloud's final state open with
`openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:DUMP_PASSPHRASE`.

**Restore tested on 2026-10-26** (Oracle, a throwaway copy with no network and nothing preloaded): the night's full backup and its WAL
from R2, replayed to 04:00:36 IST in 67 seconds; the copy opened, and its fingerprint against the live database showed every
function, policy, trigger, index, column, permission and job identical, all 86 tables present, and only the rows and counters written
since 04:00 different. The night's dump decrypted and read through to the end; `wal-g wal-verify integrity timeline` found every WAL
segment from the move to that minute (1,029, no gap).

## The move (cutover), step by step

All of it is `deploy/supabase/move.sh`, run from the laptop: every step checks itself and the first failure stops it. At night,
outside class hours (the script refuses 15:30-23:00 IST), best around 02:30 IST: the quietest hour (about one signed-in visitor an
hour then, against 5-7 by day).

**Before, the same evening:**

1. `move.sh rehearse`: today's data copied into ours and proven identical, a cloud sign-in proven on ours, the standby made. The
   cloud is not touched and the site stays on it.
2. `QS_ENV=.env.selfhosted deploy/vps/deploy.sh prepare`: the release for our own Supabase, built (on that copy) and installed on
   both machines, not switched. No commit after this, or it is prepared again: the move deploys exactly the checked-out commit.
3. `move.sh check`: everything the move needs, one line each.

**`move.sh go --yes`** (about ten minutes):

1. A test sign-in made on the cloud: the proof, at the end, that sessions carry over.
2. Nightly backups paused, WAL-G's store emptied (it holds only rehearsal copies), the standby stopped, a fresh database.
3. **The cloud made read-only** (its services' connections closed, a test change refused): from here nothing can be written there
   and lost. Should anything fail before the switch, the script makes the cloud writable again; the site never left it.
4. The copy (one snapshot), loaded in one transaction, compared line by line with the cloud (every table's rows, every object), the
   foundation compared, and the cloud fingerprinted once more: unchanged since the copy.
5. **The switch**: the prepared release, Oracle then Hostinger. `shared/env-default` on Hostinger then names `.env.selfhosted`, so a
   plain `deploy.sh` stays on our own Supabase from now on.
6. Every page refreshed (they were built on the rehearsal copy) and Cloudflare cleared.
7. Tests on the live site: the home page, the data API at `api.quizspacee.com`, and the sign-in from step 1: accepted, seen by the
   site, renewed by ours, signed out.
8. A full backup and a portable dump of the new database, then the standby made again from it.

During those minutes the site shows everything but saves nothing: a test being marked keeps its answers in the browser, and marking
it again after the switch works.

**Undo** (`move.sh undo --yes`): ours made read-only (nothing more is written where the cloud would not have it), the site back on
the last cloud release (`deploy.sh rollback --switch-backend`), the cloud writable again, every page refreshed, and a count per table
of what ours took after the switch: that would have to be carried back by hand, so the decision is made within the first half hour.
The cloud project stays read-only and untouched for a week as this undo, then it can go.

On 2026-10-26 the cloud was fingerprinted again (identical to the switch, 0 of 1,203 lines) and its final state was put in R2
(`cloud-final/`: the move's copy, its fingerprints and the cloud's sign-in settings), so deleting the project loses nothing. The
owner also keeps a full backup on the laptop, `~/Downloads/quizspacesupabasebackup` (its README): every schema of the database
(`pg_dump` 17, all 88 public and auth tables checked row for row), the move's copy, the fingerprints and every project setting
Supabase's API gives (the keys that only open the cloud left out). It held no stored files, edge functions or vault secrets, and
no other project refers to it. Its organisation
(`UIofficialwebsite's Org`, Pro) also holds the ERP portal's project: deleting Quiz Space's project does not touch it; changing the
organisation's plan does.

## The second move: Oracle → Hostinger (2026-11-07)

Owner, 2026-11-07: both databases (this one and SSP's) to Hostinger, to give the Oracle machine to the owner's agent (Hermes). Done
from the laptop at 03:29-03:35 IST with a script kept in that session's scratchpad (`qs-switch.sh`); the steps, for the record:

1. The day before, nothing switched: `/srv/supabase` on Hostinger made from Oracle's files (no data; this `docker-compose.yml` with
   Kong on 8001, no tunnel ports, the standby's settings volume `supabase-standby_db-config`, whose `pgsodium_root.key` and
   `supautils.conf` were checked identical to Oracle's), the standby's data folder moved into it (`volumes/db/data`, still a standby,
   streaming again within seconds), `supabase.slice` (6 GB), the images pulled, qs-tunnel@8001 and its ufw rule on wg0 from 10.66.0.2.
   A test sign-in made on Oracle's GoTrue (magic link, no email).
2. Oracle read-only (`alter system set default_transaction_read_only = on`, every connection ended, a write refused), a checkpoint,
   Hostinger replayed to Oracle's last position (0 bytes behind), and the fingerprint (`copy/fingerprint.sql`) of both: 1,374 lines,
   every row and object the same; only the counters differ, Hostinger ahead by at most 32 (a standby shows each counter as far as
   PostgreSQL has reserved it, 32 at a time: new ids skip a few numbers, never repeat one).
3. Hostinger promoted (`pg_promote`; timeline 2), GoTrue/PostgREST/Kong/meta/Studio started, Caddy's api and backend addresses to
   127.0.0.1:8001 / 127.0.0.1:3010, `SUPABASE_INTERNAL_URL` in `.env.selfhosted` (Hostinger http://127.0.0.1:8001, Oracle
   http://10.66.0.1:8001) and every copy restarted one at a time. Oracle was read-only for about 50 seconds.
4. Tests: the sign-in from step 1 accepted, seen by the site, renewed (a write), the account's own profile through the data API,
   signed out; pages needing the database from copies on both machines; the minute scan (`risk-scan`) running on Hostinger.
5. Backups moved: the three jobs installed on Hostinger (the same files), a full backup on the new timeline
   (base_00000002000000440000008C) and a dump at once; Oracle's jobs disabled. The first attempt (03:30) stopped itself at the
   fingerprint check (a script error: `diff` exits 1 when files differ) and made Oracle writable again after 18 seconds.

**Undo:** after Hostinger took writes there is no switch back without carrying those writes over. Oracle's old copy (stopped, its data
folder untouched, read-only by `postgresql.auto.conf`) is the state at 03:32 IST. Before deleting it, decide whether Oracle gets a new
standby of Hostinger's database (`standby/seed.sh`, pointed the other way).

## Signed-in visitors

Sessions are copied with everything else, and the cloud's key is kept for checking, so nobody who comes back after the move is
signed out. One exception: a tab left open across the switch keeps running the page code it loaded, which renews its sign-in with
the cloud; the cloud, read-only, refuses, and that tab's sign-in is dropped. One Google click brings them back, with nothing of
theirs lost. At 02:30 IST that is about one person.

## After the move, by hand

- **Users sheet:** the Apps Script properties `quizspace_URL` (`https://api.quizspacee.com`) and `quizspace_KEY` (our anon key), then
  the nightly rebuild run once to see it reads ours. Until then it reads the frozen cloud and would rebuild the tab without newer
  sign-ups. (Cloudflare's bot filter is on for the zone; in tests it did not stop calls from servers.)
- **Secrets:** reset the cloud database password (it was pasted into a chat) and rotate the users-sheet webhook secret (`sheet_hook`
  in all four databases and the `SECRET` property).
- **Email sign-in off** (`GOTRUE_EXTERNAL_EMAIL_ENABLED=false` in `docker-compose.yml`, then `docker compose up -d auth`): Google only.
  The two accounts made with an email address (not Google) can then sign in only with Google, on the same address.
- **Settings elsewhere:** the laptop's `.env.local` and the other developer's: our address and keys.
- ~~**Hostinger KVM 2 expires on 2026-11-02**~~: upgraded to KVM 8 on 2026-10-26; the database itself is there since 2026-11-07.

## Things to know

- **The cloud's pooler reuses its server connections** from one client to the next (Supavisor, session mode): a check run right after
  changing a database setting can be answered by a connection opened before the change. `copy/cloud.sh` therefore ends its own
  connection after a change and checks the setting's source on a new one ("on (database)"). The move's first attempt stopped on this.
- Database changes (migrations) now go to our own database, not the cloud: `npm run db:push` and the Supabase CLI point at the cloud
  project and would fail on its read-only database. Apply them on Hostinger (`docker exec -i supabase-db psql ...`), through
  `ssh -L 5432:127.0.0.1:5432 root@62.72.29.5`, or in Studio (backend.quizspacee.com).
- Studio (the dashboard) is the self-hosted one: tables, SQL, users, policies; no usage graphs or advisors.
- Who still calls a cloud project: the Management API's `GET /v1/projects/<ref>/analytics/endpoints/logs` (`sql`,
  `iso_timestamp_start`, `iso_timestamp_end`; ClickHouse SQL on the table `logs`, the source in `source`, e.g. `edge_logs`, and the
  fields in `log_attributes['request.path']`, `['request.headers.user_agent']`, `['request.cf.asOrganization']`...). The old
  `logs.all` endpoint answers only with a "removed" message, which looks like an empty result to a script that expects rows.
- The other developer's database changes go to our database now (on Hostinger since 2026-11-07), not the cloud project.
- Sign-in is Google only (owner, 2026-10-25): no email is ever sent and none is configured. Email sign-in stays on for the move
  itself (as on the cloud; the move's tests sign in with a magic link made and used at once) and is switched off after it.
