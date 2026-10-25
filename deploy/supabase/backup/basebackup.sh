#!/usr/bin/env bash
# Oracle (qs-db-basebackup.timer, every night): a full backup of the database to R2, encrypted (WAL-G), then backups older than
# the newest 14 are removed with the WAL they need. With the WAL qs-wal-push sends, any minute of the last 14 days can be restored
# (docs/self-hosted-supabase.md).
set -euo pipefail
# WAL-G checks that the folder it reads is the one the database reports. Inside its container that is /var/lib/postgresql/data,
# so the same path leads to the real folder here.
[ -L /var/lib/postgresql/data ] || { mkdir -p /var/lib/postgresql && ln -s /srv/supabase/volumes/db/data /var/lib/postgresql/data; }
wal-g backup-push /var/lib/postgresql/data
wal-g delete retain FULL 14 --confirm
wal-g backup-list | tail -3
