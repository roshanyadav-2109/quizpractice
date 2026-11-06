# Our own Supabase: files and steps

Why and how it fits together: `docs/self-hosted-supabase.md`. Everything lives in `/srv/supabase` on Hostinger (on Oracle until
2026-11-07, when its standby there was promoted).

| File | What it is |
|---|---|
| `docker-compose.yml` | db, auth, rest, meta, studio, kong: Supabase's official setup cut to what the site uses, versions pinned |
| `kong.yml`, `kong-entrypoint.sh` | the gateway's routes (sign-in and data only) and Supabase's own start script, unchanged |
| `roles.sql`, `jwt.sql` | Supabase's own first-start scripts, unchanged |
| `functions-admin-role.sql` | a role the cloud has and roles.sql expects (without it the first start stops halfway) |
| `pg_hba.conf`, `archive-wal.sh` | who may connect (the image's rules + the standby); where finished WAL files go |
| `parity.sql`, `skeleton.sql` | make a fresh database's foundation like the cloud's, and prove it (no difference) |
| `keys.mjs` | makes every secret, on the server; writes `/srv/supabase/.env` |
| `reset.sh` | a fresh database (keeps the keys): before a copy |
| `copy/` | `dump.sh` (from the cloud, one snapshot), `load.sh` (one transaction), `fingerprint.sql` and `verify.sh` (the check: only the lines `expected-differences.txt` names may differ), `cloud.sh` (the cloud read-only and back) |
| `move.sh`, `move-session.mjs` | the move, run from the laptop: `check`, `rehearse`, `go --yes`, `undo --yes`; a cloud sign-in proven on ours |
| `standby/` | how the standby was made (`seed.sh`, from the main database); the one on Hostinger became the main database on 2026-11-07, so none runs now |
| `backup/` | WAL to R2 (`qs-wal-push`), nightly full backup and portable dump (timers), `backup.env.example` |
| `supabase.slice` | the database comes first when the machine is busy; 5 GB for all of it |

## Setup on a new machine, in order

1. Docker (`docker.io`, `docker-compose-v2`) with `/etc/docker/daemon.json` (small logs, `live-restore`).
2. These files into `/srv/supabase` as laid out in `docker-compose.yml` (`volumes/api/`, `volumes/db/`), `supabase.slice` into
   `/etc/systemd/system/`.
3. `umask 077; node keys.mjs <cloud JWKS URL> > /srv/supabase/.env` (once: running it again changes every key).
4. `docker compose up -d db`, then `parity.sql` as supabase_admin, then `docker compose up -d`. Check: the sign-in schema at
   82 steps / 20260831180000, and `skeleton.sql` against the cloud's output: no difference. (`reset.sh` does all of this.)
5. Backups: WAL-G and rclone on the host, `backup.env` (mode 600), `backup/*.sh` into `/usr/local/sbin/` as `qs-wal-push`,
   `qs-db-basebackup`, `qs-db-dump`, the units and timers enabled.

Pitfalls met on the first setup (2026-10-25), all handled by these files: the first start stops halfway without
`functions-admin-role.sql`; PostgREST waits forever without `graphql_public` (parity); WAL-G does not run inside the db image
(Nix-built, no system loader), so WAL is handed out through `/wal-archive`; WAL-G wants the database's own path
(`/var/lib/postgresql/data` is linked on the host); the Ubuntu rclone reports false errors on R2 uploads, so dumps go up with
`curl --aws-sigv4` and the stored size is checked.
