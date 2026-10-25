#!/usr/bin/env bash
# Oracle: loads a folder made by dump.sh into our own Supabase (docs/self-hosted-supabase.md), all in one transaction: on any error
# nothing is kept. The database must be fresh (reset.sh): the Supabase foundation and the sign-in schema in place, nothing else.
#
#   load.sh /srv/supabase/copy/<name> [--rehearsal]
#
# --rehearsal also switches off the users-sheet hook in the copy, so testing a copy can never post to the real sheet.
set -euo pipefail
IN="${1:?usage: load.sh <folder> [--rehearsal]}"
REHEARSAL="${2:-}"
for f in public-schema.sql auth-triggers.sql data.sql cron.sql; do [ -s "$IN/$f" ] || [ "$f" = cron.sql ] || { echo "missing $IN/$f"; exit 1; }; done
existing=$(docker exec supabase-db psql -U supabase_admin -d postgres -Atc "select count(*) from pg_tables where schemaname = 'public'")
[ "$existing" = 0 ] || { echo "public already holds $existing tables: start from a fresh database (reset.sh)"; exit 1; }
{
  echo '\set ON_ERROR_STOP on'
  echo 'begin;'
  cat "$IN/public-schema.sql"
  cat "$IN/auth-triggers.sql"
  # Rows go in as they are, with triggers and foreign-key checks held off (they were already true on the cloud).
  echo 'set session_replication_role = replica;'
  cat "$IN/data.sql"
  echo 'set session_replication_role = origin;'
  if [ "$REHEARSAL" = --rehearsal ]; then echo "update public.sheet_hook set url = null;"; fi
  echo 'commit;'
} | docker exec -i supabase-db psql -U supabase_admin -d postgres -q -o /dev/null
# The jobs are scheduled outside that transaction, so pg_cron sees them at once.
docker exec -i supabase-db psql -U supabase_admin -d postgres -q -v ON_ERROR_STOP=1 -o /dev/null < "$IN/cron.sql"
docker exec supabase-db psql -U supabase_admin -d postgres -q -c 'analyze'
echo "loaded $IN$([ "$REHEARSAL" = --rehearsal ] && echo ' (rehearsal: the users-sheet hook is off)')"
