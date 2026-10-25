#!/usr/bin/env bash
# Oracle: the few things the move does to the cloud project's database (docs/self-hosted-supabase.md), as postgres, with the
# password in /srv/supabase/cloud.env (mode 600). Nothing here deletes or changes the cloud's data.
#
#   cloud.sh state           read-only or writable, and how busy the site was in the last 15 minutes
#   cloud.sh freeze          read-only: no change can be written there any more, so none can be lost by the copy that follows
#   cloud.sh thaw            writable again (the move's undo)
#   cloud.sh fingerprint F   fingerprint.sql on the cloud as it is now, into F (after the copy: proves nothing changed meanwhile)
#
# Read-only is a database setting, which a connection takes when it opens: the connections the cloud's services already hold
# (PostgREST, GoTrue, the pooler, the scheduled jobs) are closed, and each one they open again is read-only. Supabase's own
# superuser connections cannot be closed from here; they do not write the site's data, and the fingerprint after the copy
# would show it if anything had.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
set -a; . /srv/supabase/cloud.env; set +a
: "${CLOUD_DB_PASSWORD:?no CLOUD_DB_PASSWORD in /srv/supabase/cloud.env}"
CLOUD="host=aws-0-ap-southeast-2.pooler.supabase.com port=5432 dbname=postgres user=postgres.jvoktnrdhkpjfceohkfv sslmode=require"
# q reads SQL from its input; one runs a single statement and reads nothing (so it never swallows the input of what runs it).
q() { docker exec -i -e PGPASSWORD="$CLOUD_DB_PASSWORD" supabase-db psql "$CLOUD" -qAt -v ON_ERROR_STOP=1 "$@"; }
one() { q -c "$1" < /dev/null; }
SERVICES="usename in ('authenticator', 'supabase_auth_admin', 'supabase_storage_admin', 'postgres', 'pgbouncer')
  and coalesce(application_name, '') not like 'pg\_net%' and coalesce(application_name, '') not like 'pg\_cron%'"
close_connections() {
  one "select count(pg_terminate_backend(pid)) from pg_stat_activity where datname = 'postgres' and pid <> pg_backend_pid() and $SERVICES"
}
# What a fresh connection gets: on or off.
mode() { one 'show default_transaction_read_only'; }

case "${1:-}" in
  state)
    echo "read-only: $(mode)"
    one "select 'attempts marked, last 15 minutes: ' || count(*) from public.attempts where submitted_at > now() - interval '15 minutes'
      union all select 'sign-ins renewed, last 15 minutes: ' || count(distinct session_id) from auth.refresh_tokens
        where created_at > now() - interval '15 minutes'
      union all select 'sign-ins renewed, last hour: ' || count(distinct session_id) from auth.refresh_tokens
        where created_at > now() - interval '1 hour'"
    ;;
  freeze)
    [ "$(mode)" = off ] || { echo "the cloud is already read-only"; exit 1; }
    one 'alter database postgres set default_transaction_read_only = on'
    echo "connections closed: $(close_connections)"
    # A change already under way when its connection was closed is undone by PostgreSQL; wait until none is open.
    for i in $(seq 1 30); do
      open=$(one "select count(*) from pg_stat_activity where datname = 'postgres' and pid <> pg_backend_pid()
        and backend_xid is not null and $SERVICES")
      [ "$open" = 0 ] && break
      [ "$i" = 30 ] && { echo "changes still open after 30 s: $open"; exit 1; }
      sleep 1
    done
    [ "$(mode)" = on ] || { echo "the setting did not take"; exit 1; }
    # The proof: a change from a new connection is refused.
    if out=$(one 'update public.sheet_hook set id = id where false' 2>&1); then
      echo "a change was still accepted: NOT read-only"; exit 1
    fi
    case "$out" in *read-only*) ;; *) echo "unexpected answer to the test change: $out"; exit 1 ;; esac
    echo "the cloud is read-only (a test change was refused)"
    ;;
  thaw)
    # This connection is read-only itself until told otherwise, and ALTER DATABASE is a change.
    printf '%s\n' 'set default_transaction_read_only = off;' 'alter database postgres reset default_transaction_read_only;' | q
    echo "connections closed: $(close_connections)"
    [ "$(mode)" = off ] || { echo "the cloud is still read-only"; exit 1; }
    echo "the cloud is writable again"
    ;;
  fingerprint)
    OUT="${2:?usage: cloud.sh fingerprint <file>}"
    { echo 'begin isolation level repeatable read read only;'; cat "$HERE/fingerprint.sql"; echo 'commit;'; } | q > "$OUT"
    grep -q '^rows public\.' "$OUT" || { echo "the cloud's fingerprint is empty"; exit 1; }
    ;;
  *) echo "usage: cloud.sh state | freeze | thaw | fingerprint <file>"; exit 1 ;;
esac
