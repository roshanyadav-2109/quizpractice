#!/usr/bin/env bash
# Oracle, as root (run by the monitor's collector on Hostinger through the tunnel): the machine's and the database's figures as one
# JSON object. Read-only; a few small queries. BACKUPS=1 also asks R2 when the last full backup and dump were made (slower: ~1 s).
q() { docker exec -i supabase-db psql -U supabase_admin -d postgres -qAt "$@" < /dev/null 2>/dev/null; }
db=$(q -c "
select json_build_object(
  'size', pg_database_size('postgres'),
  'conns', (select json_object_agg(coalesce(state, 'other'), n) from (select state, count(*) n from pg_stat_activity where datname = 'postgres' group by 1) s),
  'max_conns', current_setting('max_connections')::int,
  'xacts', (select xact_commit + xact_rollback from pg_stat_database where datname = 'postgres'),
  'hit', (select round(100.0 * blks_hit / nullif(blks_hit + blks_read, 0), 2) from pg_stat_database where datname = 'postgres'),
  'replication', (select json_agg(json_build_object('name', application_name, 'state', state, 'behind', pg_wal_lsn_diff(pg_current_wal_lsn(), replay_lsn))) from pg_stat_replication),
  'users', (select count(*) from auth.users),
  'users_today', (select count(*) from auth.users where created_at >= (now() at time zone 'Asia/Kolkata')::date at time zone 'Asia/Kolkata'),
  'signins_today', (select count(*) from auth.users where last_sign_in_at >= (now() at time zone 'Asia/Kolkata')::date at time zone 'Asia/Kolkata'),
  'attempts_today', (select count(*) from public.attempts where submitted_at >= (now() at time zone 'Asia/Kolkata')::date at time zone 'Asia/Kolkata'),
  'queries', (select json_agg(t) from (select calls, round(mean_exec_time::numeric, 1) mean_ms, round(total_exec_time::numeric / 1000, 1) total_s,
              left(regexp_replace(query, '\s+', ' ', 'g'), 160) query from pg_stat_statements
              where dbid = (select oid from pg_database where datname = 'postgres') order by total_exec_time desc limit 10) t),
  'tables', (select json_agg(t) from (select relname as name, n_live_tup as rows, pg_total_relation_size(relid) as bytes
             from pg_stat_user_tables where schemaname in ('public', 'auth') order by pg_total_relation_size(relid) desc limit 10) t))")
backups=null
if [ "${BACKUPS:-0}" = 1 ]; then
  set -a; . /srv/supabase/backup.env; set +a
  full=$(wal-g backup-list --json 2>/dev/null | python3 -c 'import json,sys; print(json.load(sys.stdin)[-1]["time"])' 2>/dev/null)
  dump=$(rclone lsf r2:quizspace-db-backups/dumps 2>/dev/null | sort | tail -1)
  backups=$(printf '{"full":"%s","dump":"%s"}' "$full" "$dump")
fi
containers=$(docker ps --format '{{.Names}}={{.Status}}' | python3 -c 'import json,sys; print(json.dumps(dict(l.strip().split("=", 1) for l in sys.stdin if "=" in l)))')
copies=$(for p in 3100 3101; do printf '"%s":%s,' $p "$(curl -s -o /dev/null -m 3 -w '%{http_code}' -H 'Host: quizspacee.com' http://10.66.0.2:$p/robots.txt)"; done)
printf '{"cpu":"%s","mem":"%s","disk":"%s","load":"%s","db":%s,"backups":%s,"containers":%s,"copies":{%s},"wal_waiting":%s,"wal_push":"%s"}\n' \
  "$(head -1 /proc/stat)" "$(grep -E '^(MemTotal|MemAvailable):' /proc/meminfo | awk '{print $2}' | tr '\n' ' ')" \
  "$(df -B1 --output=size,used / | tail -1)" "$(cut -d' ' -f1-3 /proc/loadavg)" "${db:-null}" "$backups" "${containers:-{\}}" "${copies%,}" \
  "$(ls /srv/supabase/volumes/wal-archive 2>/dev/null | grep -vc '\.part$')" "$(systemctl is-active qs-wal-push)"
