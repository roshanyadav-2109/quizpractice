#!/usr/bin/env bash
# Moves the Oracle machine's two app copies onto a release that ship.sh has copied there (docs/oracle-expansion.md).
#
#   switch.sh <release>      run on the Hostinger server by deploy.sh (and by its rollback)
#   switch.sh --stop         takes both Oracle copies out: Caddy then sends every visitor to the copies on Hostinger
#
# One copy at a time, each checked from here, through the tunnel, the way Caddy reaches it: it must answer with the expected build and
# serve the home page. If either does not, both Oracle copies are stopped, so Caddy stops sending them visitors within seconds and the
# copies on Hostinger take everyone; the deploy then goes on for Hostinger as before. Exits 3 when no Oracle machine is set up.
set -euo pipefail

KEY=/root/.ssh/quizspace_oracle_deploy
ORACLE=root@10.66.0.2
SSH_OPTS=(-i "$KEY" -o BatchMode=yes -o ConnectTimeout=5)
[ -f "$KEY" ] && [ -f /etc/wireguard/wg0.conf ] || { echo "oracle: not set up on this server, skipped"; exit 3; }
# Retired by the owner on 2026-11-07 (the Oracle machine runs his agent): while this file exists, no release goes there and no copy
# is started; deploy.sh carries on with Hostinger only, as when no Oracle machine was set up.
[ -e /srv/quizspace/shared/oracle-retired ] && { echo "oracle: its copies are retired (/srv/quizspace/shared/oracle-retired), skipped"; exit 3; }
# -n: this script is itself read from standard input (deploy.sh runs it with bash -s), which an ssh left to read it would swallow.
on_oracle() { ssh -n "${SSH_OPTS[@]}" "$ORACLE" "$@"; }

out_of_rotation() {
  on_oracle 'systemctl stop quizspace quizspace-b' || true
  echo "oracle: $1 Both Oracle copies are stopped; Hostinger takes every visitor."
  exit 1
}

if [ "${1:-}" = --stop ]; then
  on_oracle 'systemctl stop quizspace quizspace-b'
  echo "oracle: both copies stopped; Hostinger takes every visitor."
  exit 0
fi

SHA="${1:?usage: switch.sh <release> | --stop}"
REL="/srv/quizspace/releases/$SHA"
BUILD=$(on_oracle "[ -f $REL/.built ] && cat $REL/.next/BUILD_ID") || out_of_rotation "release $SHA is not installed there."

on_oracle "ln -sfn $REL /srv/quizspace/current && chown -h quiz:quiz /srv/quizspace/current"
for unit_port in quizspace:3100 quizspace-b:3101; do
  unit=${unit_port%%:*}
  port=${unit_port##*:}
  on_oracle "systemctl restart $unit" || out_of_rotation "$unit did not restart."
  ok=0
  for _ in $(seq 1 45); do
    sleep 2
    health=$(curl -s -m 5 "http://10.66.0.2:$port/api/health" || true)
    # A release from before /api/health existed (a rollback) is checked by its home page alone.
    if [[ "$health" == *"\"build\":\"$BUILD\""* ]] || [[ "$health" != *'"build"'* ]]; then
      code=$(curl -s -o /dev/null -m 20 -w '%{http_code}' -H 'Host: quizspacee.com' "http://10.66.0.2:$port/" || true)
      if [ "$code" = 200 ]; then ok=1; break; fi
    fi
  done
  [ "$ok" = 1 ] || out_of_rotation "$unit (port $port) did not come up on $SHA."
  echo "oracle: $unit (port $port) answers 200 on build $BUILD"
  # The first music search of a copy reads the song catalogue (some 15 seconds): done here, so no student waits for it.
  curl -s -o /dev/null -m 90 -H 'Host: quizspacee.com' "http://10.66.0.2:$port/api/music/search?q=warm" || true
done

# Keep the release in use and the two newest others (after a rollback the one in use can be older than both).
on_oracle 'cd /srv/quizspace/releases && cur=$(basename "$(readlink -f /srv/quizspace/current)") &&
  ls -1dt */ | sed "s#/\$##" | grep -vxF "$cur" | tail -n +3 | xargs -r rm -rf'
echo "oracle: both copies on $SHA"
