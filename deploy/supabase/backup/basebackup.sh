#!/usr/bin/env bash
# Oracle (qs-db-basebackup.timer, every night): a full backup of the database to R2, encrypted (WAL-G), then backups older than
# the newest 3 are removed with the WAL they need. With the WAL qs-wal-push sends, any minute of the last 3 nights can be restored
# (docs/self-hosted-supabase.md). Three, not fourteen, since 2026-11-24: fourteen nights had filled R2 to 9.5 GB. The old ones are
# removed only after the new backup is stored, because the script stops at the first command that fails.
set -euo pipefail
# WAL-G checks that the folder it reads is the one the database reports. Inside its container that is /var/lib/postgresql/data,
# so the same path leads to the real folder here.
[ -L /var/lib/postgresql/data ] || { mkdir -p /var/lib/postgresql && ln -s /srv/supabase/volumes/db/data /var/lib/postgresql/data; }
wal-g backup-push /var/lib/postgresql/data
wal-g delete retain FULL 3 --confirm
wal-g backup-list | tail -3
