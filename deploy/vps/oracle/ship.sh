#!/usr/bin/env bash
# Copies a built release from the Hostinger server to the Oracle machine and installs its packages there (docs/oracle-expansion.md).
#
#   ship.sh <release>        run on the Hostinger server by deploy.sh, right after the build; exits 3 when no Oracle machine is set up
#
# Both machines must run the very same build: a page made by one and a click answered by the other only fit together when they come
# from one build. So the release is built once, here, and copied; only the packages are installed again on Oracle, because a few of
# them (sharp, for images) are made for the processor, and Oracle's is ARM. The build's data cache goes too (fresh from the build);
# the compiler's own cache does not. Nothing on Oracle changes for visitors until switch.sh moves it onto the release.
set -euo pipefail

SHA="${1:?usage: ship.sh <release>}"
REL="/srv/quizspace/releases/$SHA"
KEY=/root/.ssh/quizspace_oracle_deploy
ORACLE=root@10.66.0.2
SSH_OPTS=(-i "$KEY" -o BatchMode=yes -o ConnectTimeout=5 -o ServerAliveInterval=15)

[ -f "$KEY" ] && [ -f /etc/wireguard/wg0.conf ] || { echo "oracle: not set up on this server, skipped"; exit 3; }
# Retired by the owner on 2026-11-07 (the Oracle machine runs his agent): while this file exists, no release goes there and no copy
# is started; deploy.sh carries on with Hostinger only, as when no Oracle machine was set up.
[ -e /srv/quizspace/shared/oracle-retired ] && { echo "oracle: its copies are retired (/srv/quizspace/shared/oracle-retired), skipped"; exit 3; }
[ -f "$REL/.built" ] || { echo "oracle: $REL is not built" >&2; exit 1; }
# -n: this script is itself read from standard input (deploy.sh runs it with bash -s), which an ssh left to read it would swallow.
ssh -n "${SSH_OPTS[@]}" "$ORACLE" true || { echo "oracle: the machine does not answer through the tunnel" >&2; exit 1; }

# Already copied and installed (deploy.sh prepare, then the deploy that switches): the very same build, nothing to do.
BUILD_ID=$(cat "$REL/.next/BUILD_ID")
if ssh -n "${SSH_OPTS[@]}" "$ORACLE" "[ -f $REL/.built ] && [ \"\$(cat $REL/.next/BUILD_ID 2>/dev/null)\" = $BUILD_ID ]"; then
  echo "oracle: $SHA already copied and installed (build $BUILD_ID)"
  exit 0
fi

# Files that did not change are hard links to the release Oracle runs now, so a deploy sends only what is new.
PREV=$(ssh -n "${SSH_OPTS[@]}" "$ORACLE" 'basename "$(readlink -f /srv/quizspace/current 2>/dev/null)" 2>/dev/null || true')
LINK=()
[ -n "$PREV" ] && [ "$PREV" != "$SHA" ] && [ "$PREV" != current ] && LINK=(--link-dest="/srv/quizspace/releases/$PREV")
rsync -a --delete "${LINK[@]}" \
  --exclude=/node_modules --exclude=/.built --exclude=/.next/cache/turbopack --exclude=/.next/cache/images \
  -e "ssh ${SSH_OPTS[*]}" "$REL/" "$ORACLE:$REL/" < /dev/null

ssh "${SSH_OPTS[@]}" "$ORACLE" "bash -s -- $SHA" <<'REMOTE'
set -euo pipefail
SHA="$1"
REL="/srv/quizspace/releases/$SHA"
# A release built for our own Supabase (deploy.sh, QS_ENV) runs with this machine's .env.selfhosted, any other with .env.local.
case "$SHA" in *-selfhosted) ENV_FILE=.env.selfhosted ;; *) ENV_FILE=.env.local ;; esac
[ -f "/srv/quizspace/shared/$ENV_FILE" ] || { echo "oracle: /srv/quizspace/shared/$ENV_FILE does not exist"; exit 1; }
ln -sfn "/srv/quizspace/shared/$ENV_FILE" "$REL/.env.local"
chown -R quiz:quiz "$REL"
# At the lowest priority, so the copies serving visitors on this machine are not slowed.
# Packages unchanged since the release this machine runs (same package-lock.json): its own (arm64) node_modules is reused as
# hard links; otherwise npm ci.
systemd-run --wait --collect --pipe --quiet --unit="quizspace-install-$SHA" -p User=quiz -p Nice=19 -p IOSchedulingClass=idle \
  -p WorkingDirectory="$REL" -p Environment=HOME=/srv/quizspace \
  /bin/bash -c 'P=$(readlink -f /srv/quizspace/current 2>/dev/null); if [ -n "$P" ] && [ -d "$P/node_modules" ] && cmp -s "$P/package-lock.json" package-lock.json; then cp -al "$P/node_modules" node_modules && rm -rf node_modules/.cache && echo "packages: unchanged since $(basename "$P"), reused"; else npm ci --no-audit --no-fund --loglevel=error; fi && touch .built' < /dev/null
[ -f "$REL/.built" ] && [ -f "$REL/.next/BUILD_ID" ]
echo "oracle: $SHA copied and installed (build $(cat "$REL/.next/BUILD_ID"))"
REMOTE
