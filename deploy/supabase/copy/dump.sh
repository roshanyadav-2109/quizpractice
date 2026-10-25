#!/usr/bin/env bash
# Oracle: copies the cloud project's data (docs/self-hosted-supabase.md) into a folder, for load.sh. Read-only on the cloud.
#
#   CLOUD_DB_PASSWORD=... dump.sh /srv/supabase/copy/<name>
#
# The copy and the cloud's fingerprint (fingerprint.sql) are taken from one snapshot of the cloud database, so they describe the
# same instant even while students are using the site: after load.sh, ours must give the very same fingerprint.
#
# What is copied, and why so:
#   public-schema.sql  every table, function, policy, grant and trigger of the site's own schema;
#   auth-triggers.sql  the site's 7 triggers on auth.users (a new student's profile, invites, the users sheet...): they live in the
#                      auth schema, so a copy of public alone would leave them behind;
#   data.sql           every row of public and auth (users, identities, sessions, refresh tokens...), but not auth.schema_migrations
#                      (the sign-in service's own record of its set-up, already identical: 82 steps);
#   cron.sql           the 2 scheduled jobs, made again with cron.schedule.
# Not copied: pg_net's queue (passing web calls), pg_cron's run history, and storage/realtime/vault, which hold nothing.
set -euo pipefail
OUT="${1:?usage: dump.sh <folder>}"
: "${CLOUD_DB_PASSWORD:?set CLOUD_DB_PASSWORD}"
HERE="$(cd "$(dirname "$0")" && pwd)"
# The cloud through Supabase's IPv4 pooler in session mode (pg_dump and the snapshot need whole sessions).
CLOUD="host=aws-0-ap-southeast-2.pooler.supabase.com port=5432 dbname=postgres user=postgres.jvoktnrdhkpjfceohkfv sslmode=require"
mkdir -p "$OUT"
run() { docker exec -i -e PGPASSWORD="$CLOUD_DB_PASSWORD" supabase-db "$@"; }

# One session holds the snapshot open until everything is read.
coproc HOLD { run psql "$CLOUD" -qAt -v ON_ERROR_STOP=1; }
echo "begin isolation level repeatable read read only; select pg_export_snapshot();" >&"${HOLD[1]}"
read -r SNAP <&"${HOLD[0]}"
[ -n "$SNAP" ] || { echo "no snapshot"; exit 1; }
echo "snapshot $SNAP"

# < /dev/null: pg_dump reads nothing, and must not swallow the input of whatever runs this script.
run pg_dump "$CLOUD" --snapshot="$SNAP" --schema-only --schema=public --no-publications --no-subscriptions > "$OUT/public-schema.sql" < /dev/null
run pg_dump "$CLOUD" --snapshot="$SNAP" --data-only --schema=public --schema=auth --exclude-table=auth.schema_migrations > "$OUT/data.sql" < /dev/null
cat >&"${HOLD[1]}" <<SQL
\o /tmp/qs-cloud-meta.txt
-- An empty search path makes every name in the definitions schema-qualified (public.handle_new_user()), as the load needs.
set search_path = '';
select pg_get_triggerdef(t.oid) || ';'
from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'auth' and not t.tgisinternal order by t.tgname;
\o /tmp/qs-cloud-cron.txt
select format('select cron.schedule(%L, %L, %L);', jobname, schedule, command)
  || case when active then '' else format(' update cron.job set active = false where jobname = %L;', jobname) end
from cron.job order by jobid;
\o /tmp/qs-cloud-fingerprint.txt
$(cat "$HERE/fingerprint.sql")
\o
commit;
select 'qs-done';
SQL
done=0
while read -r line <&"${HOLD[0]}"; do [ "$line" = qs-done ] && { done=1; break; }; done
[ "$done" = 1 ] || { echo "the snapshot session stopped before the end: nothing usable was copied"; exit 1; }
echo '\q' >&"${HOLD[1]}"
wait "$HOLD_PID" 2>/dev/null || true
docker exec supabase-db cat /tmp/qs-cloud-meta.txt > "$OUT/auth-triggers.sql"
docker exec supabase-db cat /tmp/qs-cloud-cron.txt > "$OUT/cron.sql"
docker exec supabase-db cat /tmp/qs-cloud-fingerprint.txt > "$OUT/fingerprint.cloud.txt"
docker exec supabase-db rm -f /tmp/qs-cloud-meta.txt /tmp/qs-cloud-cron.txt /tmp/qs-cloud-fingerprint.txt
grep -q '^rows public\.' "$OUT/fingerprint.cloud.txt" || { echo "the cloud's fingerprint is empty"; exit 1; }
tail -c 200 "$OUT/data.sql" | grep -q 'PostgreSQL database dump complete' || { echo "the data copy is incomplete"; exit 1; }
echo "copied: public schema $(wc -c < "$OUT/public-schema.sql") bytes, $(grep -c 'CREATE TRIGGER' "$OUT/auth-triggers.sql") auth triggers," \
  "data $(wc -c < "$OUT/data.sql") bytes, $(grep -c 'cron.schedule' "$OUT/cron.sql") scheduled jobs, fingerprint $(wc -l < "$OUT/fingerprint.cloud.txt") lines"
