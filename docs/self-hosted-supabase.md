# Quiz Space's own Supabase

**Goal (owner, 2026-10-25):** stop paying for Supabase's cloud and run the same Supabase ourselves, on the machines we have (Oracle
first, Hostinger, Cloudflare R2), until a big VPS arrives; with no data lost, nobody signed out, nothing broken, every step
rehearsed before it is done for real. Setup files and exact steps: `deploy/supabase/` (its README).

## What runs where

```
browser ──► Cloudflare ──► Hostinger Caddy ── api.quizspacee.com ──┐ (sign-in, the few calls a browser makes)
                                                                   ▼
site copies on Oracle ─────────── 127.0.0.1:8000 ──► Kong ──► GoTrue (sign-in) ─┐
site copies on Hostinger ──tunnel─ 10.66.0.2:8000 ──►      └─► PostgREST (data) ─┴─► PostgreSQL 17.6 (Oracle)
                                                                                        │ every change, within seconds
                                                            Hostinger: standby copy ◄───┤ (streaming replication)
                                                            Cloudflare R2: backups  ◄───┘ (WAL-G: any minute of 14 days;
                                                                                           a portable dump every night, 30 days)
```

- **The same Supabase.** Supabase's own open-source software (the official self-hosting setup), only the pieces the site uses, at
  the versions the cloud project ran: PostgreSQL 17.6.1.166, GoTrue v2.197.0. The site's code does not change how it talks to it.
- **The same foundation.** A fresh self-hosted database differs from a cloud project in many hidden settings (roles, permissions,
  extensions, internal hooks). `deploy/supabase/skeleton.sql` lists them all; after `parity.sql` it shows **no difference** from the
  cloud project.
- **Private by design.** The database, gateway and dashboard listen only on Oracle itself and the tunnel. From the internet only
  `api.quizspacee.com/auth/v1/*` and `/rest/v1/*` exist, through Cloudflare (Caddy's origin lock); the dashboard is reached with
  `ssh -L 3010:127.0.0.1:3010 ubuntu@130.210.45.46`.
- **New keys.** Our backend has its own keys (made on Oracle, never on a laptop). The cloud project's public key is kept for
  checking only, so every session issued before the move stays valid until it renews (an hour at most) and nobody is signed out.
  The sign-in cookie keeps its old name (`SUPABASE_AUTH_COOKIE` in `src/lib/env.ts`): a new address would otherwise rename it.
- **Google sign-in** uses Google's own button (`signInWithIdToken`): only the client ID is needed, no secret, no redirect address,
  so nothing changes in Google Cloud.

## Backups

| What | Where | How often | Kept | Restores to |
|---|---|---|---|---|
| Standby copy | Hostinger (Docker, the same image) | every change, within seconds | always current | a machine to switch to in minutes |
| WAL + full backups (WAL-G, encrypted) | R2 `quizspace-db-backups/wal-g` | WAL within ~1 min; full nightly 03:15 IST | 14 days | any minute of those 14 days |
| Portable dump (`pg_dump`, encrypted) | R2 `quizspace-db-backups/dumps` | nightly 04:00 IST | 30 days | any machine, any processor |

The two encryption secrets (`WALG_LIBSODIUM_KEY`, `DUMP_PASSPHRASE`) are on Oracle (`/srv/supabase/backup.env`), on Hostinger and in
the laptop's `.env.local`: **without them no backup can be read.**

## The move (cutover), step by step

Everything below is scripted and rehearsed on a full copy first. Night, outside exam days and class hours.

1. **Before the window:** `reset.sh` (a fresh database: foundation, parity, the sign-in schema); the release built for our own
   Supabase (`QS_ENV=.env.selfhosted deploy/vps/deploy.sh` builds and ships it; **it is not switched yet**).
2. **Window starts:** the cloud database is made read-only, so nothing can be written there and lost.
3. `copy/dump.sh`: the copy and the cloud's fingerprint from one snapshot. `copy/load.sh`: loaded in one transaction.
4. **Check:** `copy/fingerprint.sql` on ours must equal the cloud's, line for line: every table's rows, every function, policy,
   trigger, index, constraint, view and permission. Any difference: stop, the cloud goes back to writable, nothing has changed.
5. **Switch:** the prepared release is switched in (Oracle first, then Hostinger); Cloudflare is cleared and every cache refreshed.
6. **Tests** on the live site: pages, a session from before the move still signed in, a new Google sign-in, a paper attempt saved,
   a teacher's save, an admin page, a Java run.
7. **Window ends.** The cloud project stays read-only (untouched) as the undo for a week, then it can go.

**Undo:** `deploy/vps/deploy.sh rollback` (the previous release, with its old settings) and the cloud back to writable. Changes
made on our own Supabase after the switch would then have to be copied back, so the decision is made within the first half hour.

## Things to know

- Studio (the dashboard) is the self-hosted one: tables, SQL, users, policies; no usage graphs or advisors.
- The other developer's database changes go to our database now (through the tunnel), not the cloud project.
- Sign-in emails: the cloud sent them for us; here none are configured (648 of 649 accounts use Google; only the 2 email
  accounts would need password-reset mail).
