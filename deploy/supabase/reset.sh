#!/usr/bin/env bash
# Oracle: starts our own Supabase's database again from nothing (docs/self-hosted-supabase.md), so a copy (copy/load.sh) lands in a
# clean database: the image's own set-up (all of it: a failed step stops here), parity.sql, then the sign-in service's 82 steps.
# Keeps .env (the keys) and backup.env. EVERYTHING IN THE DATABASE IS LOST: only for before the move.
#
#   reset.sh --yes-wipe-the-database
set -euo pipefail
[ "${1:-}" = --yes-wipe-the-database ] || { echo "usage: reset.sh --yes-wipe-the-database"; exit 1; }
S=/srv/supabase
cd "$S"
healthy() { for _ in $(seq 1 90); do [ "$(docker inspect -f '{{.State.Health.Status}}' "$1" 2>/dev/null)" = healthy ] && return 0; sleep 2; done; echo "$1 did not become healthy"; return 1; }
docker compose down
docker volume rm -f supabase_db-config >/dev/null
rm -rf "$S/volumes/db/data" && mkdir -p "$S/volumes/db/data"
find "$S/volumes/wal-archive" -mindepth 1 -delete
docker compose up -d db
healthy supabase-db
steps=$(docker logs supabase-db 2>&1 | grep -c 'migrate.sh: running')
errors=$(docker logs supabase-db 2>&1 | grep -E 'ERROR|FATAL' | grep -vc 'role "postgres" does not exist' || true)
[ "$errors" = 0 ] || { echo "the image's set-up reported errors:"; docker logs supabase-db 2>&1 | grep -E 'ERROR|FATAL' | head; exit 1; }
docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -q < "$S/parity.sql"
docker compose up -d
for c in supabase-auth supabase-rest supabase-meta supabase-studio supabase-kong; do healthy "$c"; done
migrations=$(docker exec supabase-db psql -U supabase_admin -d postgres -Atc "select count(*) || ' ' || max(version) from auth.schema_migrations")
[ "$migrations" = "82 20260831180000" ] || { echo "the sign-in schema is not the cloud's: $migrations"; exit 1; }
echo "fresh: $steps set-up steps, parity applied, sign-in schema at $migrations, every service healthy"
