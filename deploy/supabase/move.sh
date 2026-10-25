#!/usr/bin/env bash
# The move from the Supabase cloud project to our own Supabase on Oracle (docs/self-hosted-supabase.md), run from this laptop, in
# the repository. Each step checks itself; the first failure stops everything.
#
#   deploy/supabase/move.sh check            what the move needs, checked one by one; changes nothing
#   deploy/supabase/move.sh rehearse         today's data copied into our Supabase and checked, the cloud untouched, the site left
#                                            on the cloud (what a release for our own Supabase is then built and tried on)
#   deploy/supabase/move.sh go --yes         the move itself
#   deploy/supabase/move.sh undo --yes       back to the cloud
#
# Needs MOVE_TEST_EMAIL (an account the tests sign in with: a magic link made and used at once, no email sent), the keys
# ~/.ssh/quizspace_oracle and ~/.ssh/quizspace_vps, the cloud's keys in .env.local, and for go the release
# for our own Supabase prepared on both machines: QS_ENV=.env.selfhosted deploy/vps/deploy.sh prepare.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
CMD="${1:-}"
YES="${2:-}"
STATE="$HOME/.quizspace-move"
mkdir -p "$STATE" && chmod 700 "$STATE"
NAME="${CMD}-$(date +%Y%m%d-%H%M%S)"
exec > >(tee -a "$STATE/$NAME.log") 2>&1

API=https://api.quizspacee.com
SITE=https://quizspacee.com
COPY=/srv/supabase/copy
ORACLE_OPTS=(-i "$HOME/.ssh/quizspace_oracle" -o IdentitiesOnly=yes -o BatchMode=yes -o ServerAliveInterval=15)
ORACLE_SSH=(ssh "${ORACLE_OPTS[@]}" ubuntu@130.210.45.46)
HOST_SSH=(ssh -i "$HOME/.ssh/quizspace_vps" -o IdentitiesOnly=yes -o BatchMode=yes -o ServerAliveInterval=15 root@62.72.29.5)
oracle() { "${ORACLE_SSH[@]}" sudo bash -c "$(printf '%q' "$1")" < /dev/null; }
host() { "${HOST_SSH[@]}" bash -c "$(printf '%q' "$1")" < /dev/null; }
envval() { grep -E "^$1=" "${2:-.env.local}" | head -1 | cut -d= -f2- | sed -E "s/^[\"']|[\"']$//g"; }
step() { echo; echo "== $(date '+%H:%M:%S') $*"; }
ours_sql() { oracle "docker exec supabase-db psql -U supabase_admin -d postgres -qAt -v ON_ERROR_STOP=1 -c $(printf '%q' "$1")"; }

SHA=$(git rev-parse --short HEAD)
REL="$SHA-selfhosted"
CLOUD_REF=jvoktnrdhkpjfceohkfv
session() {
  CLOUD_URL="https://$CLOUD_REF.supabase.co" CLOUD_ANON_KEY="$(envval NEXT_PUBLIC_SUPABASE_ANON_KEY)" \
    CLOUD_SERVICE_KEY="$(envval SUPABASE_SERVICE_ROLE_KEY)" API_URL="${API_URL:-$API}" ANON_KEY="$(our_anon)" \
    node deploy/supabase/move-session.mjs "$@"
}
# /srv/supabase/.env holds each value in single quotes (keys.mjs), as Docker reads them; the quotes are not part of the key.
ours_env() { oracle "grep '^$1=' /srv/supabase/.env | cut -d= -f2- | sed -E \"s/^'(.*)'\\\$/\\1/\""; }
our_anon() { ours_env ANON_KEY; }

# Our anon and service keys, as Oracle's /srv/supabase/.env holds them, are the ones both machines' .env.selfhosted give the site.
keys_match() {
  local ours host_keys oracle_keys
  ours=$(printf '%s\n' "$(ours_env ANON_KEY)" "$(ours_env SERVICE_ROLE_KEY)" | md5sum)
  host_keys=$(host "grep -E '^(NEXT_PUBLIC_SUPABASE_ANON_KEY|SUPABASE_SERVICE_ROLE_KEY)=' /srv/quizspace/shared/.env.selfhosted | sort | cut -d= -f2- | md5sum")
  oracle_keys=$(oracle "grep -E '^(NEXT_PUBLIC_SUPABASE_ANON_KEY|SUPABASE_SERVICE_ROLE_KEY)=' /srv/quizspace/shared/.env.selfhosted | sort | cut -d= -f2- | md5sum")
  [ "$ours" = "$host_keys" ] && [ "$ours" = "$oracle_keys" ]
}

# --- the files this repository puts on the machines -------------------------------------------------------------------------------
# rehearse installs them from this checkout; check (and so go) refuses when any installed copy differs, so the move runs exactly
# what was rehearsed. Paths: in deploy/supabase, then on the machine.
ORACLE_FILES=(
  docker-compose.yml:/srv/supabase/docker-compose.yml parity.sql:/srv/supabase/parity.sql skeleton.sql:/srv/supabase/skeleton.sql
  reset.sh:/srv/supabase/reset.sh keys.mjs:/srv/supabase/keys.mjs staging.sh:/srv/supabase/staging.sh
  staging-test.mjs:/srv/supabase/staging-test.mjs supabase.slice:/etc/systemd/system/supabase.slice
  kong.yml:/srv/supabase/volumes/api/kong.yml kong-entrypoint.sh:/srv/supabase/volumes/api/kong-entrypoint.sh
  roles.sql:/srv/supabase/volumes/db/roles.sql jwt.sql:/srv/supabase/volumes/db/jwt.sql
  functions-admin-role.sql:/srv/supabase/volumes/db/functions-admin-role.sql pg_hba.conf:/srv/supabase/volumes/db/pg_hba.conf
  archive-wal.sh:/srv/supabase/volumes/db/archive-wal.sh
  copy/dump.sh:/srv/supabase/copy/dump.sh copy/load.sh:/srv/supabase/copy/load.sh copy/verify.sh:/srv/supabase/copy/verify.sh
  copy/cloud.sh:/srv/supabase/copy/cloud.sh copy/fingerprint.sql:/srv/supabase/copy/fingerprint.sql
  copy/expected-differences.txt:/srv/supabase/copy/expected-differences.txt
  backup/wal-push.sh:/usr/local/sbin/qs-wal-push backup/basebackup.sh:/usr/local/sbin/qs-db-basebackup backup/dump.sh:/usr/local/sbin/qs-db-dump
  backup/qs-wal-push.service:/etc/systemd/system/qs-wal-push.service
  backup/qs-db-basebackup.service:/etc/systemd/system/qs-db-basebackup.service backup/qs-db-basebackup.timer:/etc/systemd/system/qs-db-basebackup.timer
  backup/qs-db-dump.service:/etc/systemd/system/qs-db-dump.service backup/qs-db-dump.timer:/etc/systemd/system/qs-db-dump.timer
)
HOST_FILES=(
  standby/docker-compose.yml:/srv/supabase-standby/docker-compose.yml standby/seed.sh:/srv/supabase-standby/seed.sh
  pg_hba.conf:/srv/supabase-standby/pg_hba.conf
)
# The pairs whose installed copy is not this checkout's.
stale() {
  local m="$1" p remote dst
  shift
  remote=$($m "md5sum $(for p in "$@"; do printf '%s ' "${p#*:}"; done) 2>/dev/null || true")
  for p in "$@"; do
    dst="${p#*:}"
    grep -qx "$(md5 -q "deploy/supabase/${p%%:*}")  $dst" <<< "$remote" || echo "$p"
  done
}
install_files() {
  local m="$1" p src dst mode changed
  shift
  changed=$(stale "$m" "$@")
  [ -n "$changed" ] || { echo "$m: every file already as in this checkout"; return 0; }
  for p in $changed; do
    src="deploy/supabase/${p%%:*}"; dst="${p#*:}"
    case "$dst" in *.sh | *.mjs | /usr/local/sbin/*) mode=755 ;; *) mode=644 ;; esac
    if [ "$m" = oracle ]; then
      "${ORACLE_SSH[@]}" "sudo sh -c 'cat > /tmp/qs-install && install -m $mode -o root -g root /tmp/qs-install $dst && rm /tmp/qs-install'" < "$src"
    else
      "${HOST_SSH[@]}" "cat > /tmp/qs-install && install -m $mode /tmp/qs-install $dst && rm /tmp/qs-install" < "$src"
    fi
    echo "$m: installed $dst"
  done
  if grep -q /etc/systemd/system/ <<< "$changed"; then $m "systemctl daemon-reload"; fi
  if grep -q /usr/local/sbin/qs-wal-push <<< "$changed"; then $m "systemctl restart qs-wal-push"; fi
  [ -z "$(stale "$m" "$@")" ] || { echo "$m: files still differ after installing"; exit 1; }
}

# --- check -------------------------------------------------------------------------------------------------------------------------
FAILS=0
need() {
  if ( eval "$2" ) > /dev/null 2>&1; then echo "  ok    $1"; else echo "  FAIL  $1"; FAILS=$((FAILS + 1)); fi
}
check() {
  local full="$1"
  step "checks ($([ "$full" = 1 ] && echo 'for the move' || echo 'for a rehearsal'))"
  need "MOVE_TEST_EMAIL is set" '[ -n "${MOVE_TEST_EMAIL:-}" ]'
  need ".env.local here holds the cloud project's keys" '[ "$(envval NEXT_PUBLIC_SUPABASE_URL)" = "https://$CLOUD_REF.supabase.co" ] && [ -n "$(envval SUPABASE_SERVICE_ROLE_KEY)" ]'
  need "our Supabase on Oracle: every service healthy" 'for c in supabase-db supabase-auth supabase-rest supabase-meta supabase-studio supabase-kong; do [ "$(oracle "docker inspect -f {{.State.Health.Status}} $c")" = healthy ] || exit 1; done'
  need "Oracle: more than 5 GB free" '[ "$(oracle "df --output=avail -BG / | tail -1 | tr -dc 0-9")" -gt 5 ]'
  need "Oracle: WAL is being sent to R2 (qs-wal-push)" '[ "$(oracle "systemctl is-active qs-wal-push")" = active ]'
  need "the cloud answers (and is writable)" '[ "$(oracle "$COPY/cloud.sh state" | head -1)" = "read-only: off" ]'
  if [ "$full" = 1 ]; then
    need "Oracle runs this checkout's files (as rehearsed: rehearse installs them)" '[ -z "$(stale oracle "${ORACLE_FILES[@]}")" ]'
    need "Hostinger runs this checkout's standby files" '[ -z "$(stale host "${HOST_FILES[@]}")" ]'
    need "this checkout is clean and pushed (the move deploys $SHA)" 'git diff --quiet HEAD -- && [ "$(git rev-parse HEAD)" = "$(git rev-parse @{u})" ]'
    need "release $REL built on Hostinger" 'host "[ -f /srv/quizspace/releases/$REL/.built ]"'
    need "release $REL installed on Oracle, the same build" 'b=$(host "cat /srv/quizspace/releases/$REL/.next/BUILD_ID") && [ -n "$b" ] && [ "$b" = "$(oracle "[ -f /srv/quizspace/releases/$REL/.built ] && cat /srv/quizspace/releases/$REL/.next/BUILD_ID")" ]'
    local only='^(NEXT_PUBLIC_SUPABASE_URL|NEXT_PUBLIC_SUPABASE_ANON_KEY|SUPABASE_SERVICE_ROLE_KEY|SUPABASE_INTERNAL_URL)='
    for m in host oracle; do
      need "$m: .env.selfhosted differs from .env.local only in the four Supabase settings" "[ \"\$($m \"grep -vE '$only' /srv/quizspace/shared/.env.local | sort | md5sum\")\" = \"\$($m \"grep -vE '$only' /srv/quizspace/shared/.env.selfhosted | sort | md5sum\")\" ]"
      need "$m: .env.selfhosted points the browser at $API" "$m \"grep -qx 'NEXT_PUBLIC_SUPABASE_URL=$API' /srv/quizspace/shared/.env.selfhosted\""
    done
    need "Hostinger reaches our Supabase through the tunnel (SUPABASE_INTERNAL_URL)" 'host "grep -qx SUPABASE_INTERNAL_URL=http://10.66.0.2:8000 /srv/quizspace/shared/.env.selfhosted" && [ "$(host "curl -s -o /dev/null -m 5 -w %{http_code} http://10.66.0.2:8000/auth/v1/health -H apikey:$(our_anon)")" = 200 ]'
    need "Oracle reaches it on the machine itself" 'oracle "grep -qx SUPABASE_INTERNAL_URL=http://127.0.0.1:8000 /srv/quizspace/shared/.env.selfhosted"'
    need "both machines hold our own keys (the anon and service keys of /srv/supabase/.env)" keys_match
    need "Hostinger holds REVALIDATE_SECRET (to refresh every page after the switch)" 'host "grep -q ^REVALIDATE_SECRET=. /srv/quizspace/shared/.env.selfhosted"'
    need "$API answers from the internet" '[ "$(curl -s -o /dev/null -m 10 -w %{http_code} "$API/auth/v1/health" -H "apikey: $(our_anon)")" = 200 ]'
    need "outside class hours (15:30-23:00 IST)" 'm=$(TZ=Asia/Kolkata date +%H%M); [ "$m" -lt 1530 ] || [ "$m" -ge 2300 ]'
  fi
  echo "  --    the cloud now:"; oracle "$COPY/cloud.sh state" | sed 's/^/          /'
  [ "$FAILS" = 0 ] || { echo; echo "$FAILS check(s) failed: nothing was done."; exit 1; }
}

# Every cached page and piece of content expired, on every copy of the site, and Cloudflare's copies cleared: asked of a copy on
# Hostinger with the server's own secret (src/app/api/revalidate), which tells the other copies itself (APP_PEER_URLS).
refresh_pages() {
  host 'secret=$(grep "^REVALIDATE_SECRET=" /srv/quizspace/shared/.env.local | cut -d= -f2-)
        curl -s -m 60 -X POST http://127.0.0.1:3100/api/revalidate -H "Host: quizspacee.com" -H "Authorization: Bearer $secret" \
          -H "Content-Type: application/json" -d "{\"tags\":[\"taxonomy\",\"catalogue\",\"spotlight\",\"solutions\",\"search\",\"activity\"]}"; echo'
}

# --- the copy, shared by rehearse and go ------------------------------------------------------------------------------------------
pause_backups() { oracle "systemctl stop qs-db-basebackup.timer qs-db-dump.timer"; echo "nightly backups paused"; }
resume_backups() { oracle "systemctl start qs-db-basebackup.timer qs-db-dump.timer"; echo "nightly backups resumed"; }
fresh_database() {
  # The standby on Hostinger follows the database about to be replaced: stopped first, made again from the new one (seed).
  host "if [ -f /srv/supabase-standby/docker-compose.yml ]; then cd /srv/supabase-standby && docker compose down 2>&1 | tail -1; fi"
  step "a fresh database on Oracle"
  oracle "/srv/supabase/reset.sh --yes-wipe-the-database"
}
standby() {
  step "the standby on Hostinger, made again from the new database"
  host "/srv/supabase-standby/seed.sh" || echo "!! the standby could not be made (see above): the site is unaffected; run /srv/supabase-standby/seed.sh on Hostinger"
}
copy_and_load() {
  local mode="$1"   # --rehearsal or empty
  step "the copy, from one snapshot of the cloud"
  oracle "set -a; . /srv/supabase/cloud.env; set +a; $COPY/dump.sh $COPY/$NAME"
  step "loaded, in one transaction"
  oracle "$COPY/load.sh $COPY/$NAME $mode"
  step "compared with the cloud: every table's rows, every object"
  oracle "$COPY/verify.sh $COPY/$NAME $mode"
  oracle "docker exec -i supabase-db psql -U supabase_admin -d postgres -qAt -v ON_ERROR_STOP=1 < /srv/supabase/skeleton.sql > /tmp/qs-skeleton.txt
          diff /srv/supabase/skeleton.cloud.txt /tmp/qs-skeleton.txt > /dev/null && rm /tmp/qs-skeleton.txt" \
    && echo "the foundation: no difference from the cloud" || { echo "the foundation differs from the cloud (skeleton.sql)"; exit 1; }
}

case "$CMD" in
  check)
    check 1
    ;;

  rehearse)
    step "this checkout's files on both machines"
    install_files oracle "${ORACLE_FILES[@]}"
    install_files host "${HOST_FILES[@]}"
    check 0
    step "a sign-in on the cloud, for the test after the copy"
    session take "$STATE/session-$NAME.json"
    pause_backups
    trap 'resume_backups' EXIT
    fresh_database
    copy_and_load --rehearsal
    step "the sign-in from the cloud, on ours"
    if [ "$(curl -s -o /dev/null -m 10 -w %{http_code} "$API/auth/v1/health" -H "apikey: $(our_anon)")" = 200 ]; then
      session check "$STATE/session-$NAME.json"
    else
      # $API is not set up yet: our gateway straight, through an SSH tunnel.
      ssh "${ORACLE_OPTS[@]}" -f -N -o ExitOnForwardFailure=yes -L 18000:127.0.0.1:8000 ubuntu@130.210.45.46 && trap 'pkill -f "18000:127.0.0.1:8000" || true; resume_backups' EXIT
      API_URL=http://127.0.0.1:18000 session check "$STATE/session-$NAME.json"
    fi
    session drop "$STATE/session-$NAME.json"
    rm -f "$STATE/session-$NAME.json"
    standby
    echo; echo "rehearsal $NAME: copied, loaded and identical; our Supabase now holds today's data (users-sheet hook off). Nothing switched."
    ;;

  go)
    [ "$YES" = --yes ] || { echo "the move changes the live site: run it as  move.sh go --yes"; exit 1; }
    check 1
    step "a sign-in on the cloud, for the test after the switch"
    session take "$STATE/session-$NAME.json"
    pause_backups
    FROZEN=0
    SWITCHED=0
    finish() {
      if [ "$FROZEN" = 1 ] && [ "$SWITCHED" = 0 ]; then
        echo; echo "!! the move stopped before the switch: the cloud is made writable again, the site never left it"
        oracle "$COPY/cloud.sh thaw" || echo "!! COULD NOT make the cloud writable: run  ssh oracle sudo $COPY/cloud.sh thaw"
      fi
      resume_backups || true
    }
    trap finish EXIT
    fresh_database
    # Only once the database before it is gone (reset.sh stops it and clears what it had not sent), so nothing of it comes after.
    step "WAL-G's store in R2 emptied (rehearsal copies only: ours has held no live data yet)"
    oracle "set -o pipefail; set -a; . /srv/supabase/backup.env; set +a; wal-g delete everything FORCE --confirm 2>&1 | tail -2"
    step "the cloud made read-only"
    FROZEN=1
    oracle "$COPY/cloud.sh freeze"
    copy_and_load ""
    step "the cloud again: nothing changed there since the copy"
    oracle "$COPY/cloud.sh fingerprint $COPY/$NAME/fingerprint.cloud-after.txt && cmp $COPY/$NAME/fingerprint.cloud.txt $COPY/$NAME/fingerprint.cloud-after.txt" \
      && echo "the cloud is exactly as copied" || { echo "the cloud changed after the copy"; exit 1; }

    step "the switch: release $REL, on Oracle then Hostinger"
    QS_ENV=.env.selfhosted deploy/vps/deploy.sh || true
    [ "$(host 'basename "$(readlink -f /srv/quizspace/current)"')" = "$REL" ] || { echo "Hostinger did not switch to $REL"; exit 1; }
    SWITCHED=1
    host "echo .env.selfhosted > /srv/quizspace/shared/env-default"
    # A count of the changes in each table from here on, for an undo to say what ours took after the switch.
    oracle "docker exec supabase-db psql -U supabase_admin -d postgres -qAt -c \"select relname, n_tup_ins + n_tup_upd + n_tup_del from pg_stat_user_tables where schemaname in ('public', 'auth') order by 1\" > $COPY/$NAME/changes-at-switch.txt"

    step "every page refreshed (they were built on the rehearsal copy)"
    refresh_pages

    step "tests on the live site"
    code=$(curl -s -o /dev/null -m 20 -w %{http_code} "$SITE/") && [ "$code" = 200 ] && echo "ok: the home page answers 200" || { echo "FAIL: the home page answers $code"; exit 1; }
    code=$(curl -s -o /dev/null -m 20 -w %{http_code} "$API/rest/v1/subjects?select=id&limit=1" -H "apikey: $(our_anon)") && [ "$code" = 200 ] \
      && echo "ok: the data API answers 200 at $API" || { echo "FAIL: the data API answers $code"; exit 1; }
    SITE_URL="$SITE" session check "$STATE/session-$NAME.json"
    rm -f "$STATE/session-$NAME.json"

    step "backups of the database as it is now: a full one to R2 and a portable dump"
    oracle "systemctl start qs-db-basebackup.service && systemctl start qs-db-dump.service" && echo "both done" \
      || echo "!! a backup did not complete: see journalctl -u qs-db-basebackup -u qs-db-dump on Oracle (the site is unaffected)"
    standby
    echo; echo "MOVED ($NAME): the site runs on our own Supabase. The cloud is read-only and untouched: the undo is  move.sh undo --yes"
    ;;

  undo)
    [ "$YES" = --yes ] || { echo "the undo changes the live site: run it as  move.sh undo --yes"; exit 1; }
    LAST=$(oracle "ls -1d $COPY/go-* 2>/dev/null | tail -1")
    step "ours made read-only, so nothing more is written where the cloud would not have it"
    ours_sql "alter database postgres set default_transaction_read_only = on"
    ours_sql "select count(pg_terminate_backend(pid)) from pg_stat_activity where datname = 'postgres' and pid <> pg_backend_pid() and usename in ('authenticator', 'supabase_auth_admin', 'postgres')" > /dev/null
    step "the site back on the cloud release"
    deploy/vps/deploy.sh rollback --switch-backend
    host "rm -f /srv/quizspace/shared/env-default"
    step "the cloud writable again"
    oracle "$COPY/cloud.sh thaw"
    step "every page refreshed"
    refresh_pages
    if [ -n "$LAST" ]; then
      step "what ours took after the switch (not on the cloud): changes per table"
      oracle "docker exec supabase-db psql -U supabase_admin -d postgres -qAt -c \"select relname, n_tup_ins + n_tup_upd + n_tup_del from pg_stat_user_tables where schemaname in ('public', 'auth') order by 1\" > /tmp/qs-changes-now.txt
              LC_ALL=C join -t '|' $LAST/changes-at-switch.txt /tmp/qs-changes-now.txt | awk -F'|' '\$3 != \$2 { print \"  \" \$1 \": \" \$3 - \$2 }'; rm -f /tmp/qs-changes-now.txt"
    fi
    echo; echo "UNDONE: the site runs on the cloud again. Our Supabase is read-only and keeps what it had."
    ;;

  *)
    sed -n '2,14p' "$0"; exit 1
    ;;
esac
