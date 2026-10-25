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
# The copy creates the public schema; a fresh database has it already, with Supabase's own permissions. Exactly that one line is
# left out: its owner, comment, permissions and default permissions, which follow it in the copy, are applied as they are.
[ "$(grep -cx 'CREATE SCHEMA public;' "$IN/public-schema.sql")" = 1 ] || { echo "public-schema.sql: expected one CREATE SCHEMA public"; exit 1; }
existing=$(docker exec supabase-db psql -U supabase_admin -d postgres -Atc "select count(*) from pg_tables where schemaname = 'public'")
[ "$existing" = 0 ] || { echo "public already holds $existing tables: start from a fresh database (reset.sh)"; exit 1; }
{
  echo '\set ON_ERROR_STOP on'
  echo 'begin;'
  # Supabase's default privileges in public would grant every new table and function to anon and authenticated, and the copy only
  # adds the cloud's grants on top: they are taken away while the copy loads, and the copy sets them again, as the cloud has them,
  # at its end. Without this, objects the cloud keeps from visitors (profiles, admin functions...) would be open to them.
  cat <<'SQL'
do $$
declare
  d record;
  g record;
begin
  for d in select defaclrole, defaclobjtype, defaclacl from pg_default_acl where defaclnamespace = 'public'::regnamespace loop
    for g in select distinct grantee from aclexplode(d.defaclacl) loop
      execute format('alter default privileges for role %I in schema public revoke all on %s from %s',
        d.defaclrole::regrole::text,
        case d.defaclobjtype when 'r' then 'tables' when 'S' then 'sequences' when 'f' then 'functions' when 'T' then 'types' end,
        case when g.grantee = 0 then 'public' else quote_ident(g.grantee::regrole::text) end);
    end loop;
  end loop;
end $$;
SQL
  grep -vx 'CREATE SCHEMA public;' "$IN/public-schema.sql"
  cat "$IN/auth-triggers.sql"
  # Rows go in as they are, with triggers and foreign-key checks held off (they were already true on the cloud).
  echo 'set session_replication_role = replica;'
  cat "$IN/data.sql"
  echo 'set session_replication_role = origin;'
  # No hook row: sheet_post() finds no address and does nothing (the address column may not be empty).
  if [ "$REHEARSAL" = --rehearsal ]; then echo "delete from public.sheet_hook;"; fi
  echo 'commit;'
} | docker exec -i supabase-db psql -U supabase_admin -d postgres -q -o /dev/null
# The jobs are scheduled outside that transaction, so pg_cron sees them at once; as postgres, the role they run as on the cloud.
{ echo 'set role postgres;'; cat "$IN/cron.sql"; } | docker exec -i supabase-db psql -U supabase_admin -d postgres -q -v ON_ERROR_STOP=1 -o /dev/null
docker exec supabase-db psql -U supabase_admin -d postgres -q -c 'analyze'
echo "loaded $IN$([ "$REHEARSAL" = --rehearsal ] && echo ' (rehearsal: the users-sheet hook is off)')"
