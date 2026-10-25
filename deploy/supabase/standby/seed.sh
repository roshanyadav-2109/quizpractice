#!/usr/bin/env bash
# Hostinger: makes the standby copy of our own Supabase's database from the main one on Oracle (docs/self-hosted-supabase.md): a
# full copy through the tunnel (pg_basebackup), after which it follows every change as it happens. Run after every new main
# database (the move makes one), and if the standby ever falls too far behind (Oracle then gives up its slot: 10 GB of changes).
# What the standby held before is replaced; the main database is only read.
#
#   seed.sh
set -euo pipefail
S=/srv/supabase-standby
IMAGE=supabase/postgres:17.6.1.166
SLOT=hostinger_standby
ORACLE=(ssh -i /root/.ssh/quizspace_oracle_deploy -o BatchMode=yes -o ConnectTimeout=5 root@10.66.0.2)
# REPLICATOR_PASSWORD: the standby's own login to the main database (mode 600, never in git).
. "$S/replication.env"
: "${REPLICATOR_PASSWORD:?no REPLICATOR_PASSWORD in $S/replication.env}"
on_main() { "${ORACLE[@]}" "docker exec -i supabase-db psql -U supabase_admin -d postgres -qAt -v ON_ERROR_STOP=1"; }
cd "$S"

docker compose down 2>/dev/null || true

# The standby's login on the main database and a fresh slot for it (a new main database has neither). Statement logging is off for
# this session, so the password is not written to the main database's log.
on_main <<SQL
set log_statement = 'none';
do \$\$ begin
  if not exists (select from pg_roles where rolname = 'qs_replicator') then create role qs_replicator with replication login; end if;
end \$\$;
alter role qs_replicator password '$REPLICATOR_PASSWORD';
select pg_drop_replication_slot(slot_name) from pg_replication_slots where slot_name = '$SLOT';
SQL

# The main database's own settings files (/etc/postgresql-custom), as they are there.
docker volume rm -f supabase-standby_db-config > /dev/null
docker volume create supabase-standby_db-config > /dev/null
"${ORACLE[@]}" "docker exec supabase-db tar -c -C /etc/postgresql-custom ." < /dev/null \
  | docker run --rm -i --user root --entrypoint tar -v supabase-standby_db-config:/c "$IMAGE" -x -C /c

# The full copy, by the image's own pg_basebackup, as the image's postgres user (whose files they must be). -R makes it a standby
# of the main database; -C -S gives it its slot, so Oracle keeps every change until the standby has it. Docker here maps container
# users onto a range of host users (userns-remap, /etc/docker/daemon.json): the folder belongs to postgres as mapped. The container's
# own network reaches Oracle through the tunnel (the host network is refused under that mapping).
uid=$(docker run --rm --entrypoint id "$IMAGE" -u postgres)
gid=$(docker run --rm --entrypoint id "$IMAGE" -g postgres)
if docker info --format '{{.SecurityOptions}}' | grep -q 'name=userns'; then
  uid=$(( $(awk -F: '$1 == "dockremap" { print $2 }' /etc/subuid) + uid ))
  gid=$(( $(awk -F: '$1 == "dockremap" { print $2 }' /etc/subgid) + gid ))
fi
rm -rf "$S/data" && mkdir -p "$S/data" && chown "$uid:$gid" "$S/data" && chmod 700 "$S/data"
docker run --rm --user postgres -v "$S/data":/data -e PGPASSWORD="$REPLICATOR_PASSWORD" --entrypoint pg_basebackup "$IMAGE" \
  -h 10.66.0.2 -p 5432 -U qs_replicator -D /data -X stream -R -C -S "$SLOT" --checkpoint=fast
[ -f "$S/data/standby.signal" ] || { echo "the copy is not set up as a standby"; exit 1; }

docker compose up -d
for _ in $(seq 1 60); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' supabase-standby 2>/dev/null)" = healthy ] && break
  sleep 2
done
recovery=$(docker exec supabase-standby psql -U supabase_admin -d postgres -qAt -c 'select pg_is_in_recovery()')
[ "$recovery" = t ] || { echo "the standby is not in recovery: $recovery"; exit 1; }
for _ in $(seq 1 30); do
  state=$(echo "select state from pg_stat_replication where application_name = 'walreceiver' or usename = 'qs_replicator';" | on_main)
  [ "$state" = streaming ] && break
  sleep 2
done
[ "$state" = streaming ] || { echo "the main database does not see the standby streaming: '$state'"; exit 1; }
echo "standby ready: a full copy of the main database, following its changes (streaming, slot $SLOT)"
