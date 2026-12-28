#!/usr/bin/env bash
# Deploys this repository's current commit (git HEAD, as pushed) to the VPS.
#
#   deploy/vps/deploy.sh            deploy HEAD
#   deploy/vps/deploy.sh prepare    build HEAD and copy it to Oracle, without switching to it (before a move: the switch is then quick)
#   deploy/vps/deploy.sh rollback   go back to the previous release on the same database
#   QS_PREBUILT=<file.tgz> deploy/vps/deploy.sh   deploy a release built elsewhere (GitHub: .github/workflows/build-release.yml): the server
#                                   unpacks it and installs packages only, so it needs little memory instead of the build's 7 GB
#   deploy/vps/deploy.sh rollback --switch-backend   go back to the previous release on the other one (only to undo a database move)
#
# The new release is built beside the running one, in a cgroup capped at 3 of the 8 CPUs and 6 GB so the other site
# and the copies serving visitors are never starved. The site keeps serving the old release until the build has succeeded,
# then it switches, restarts the copies of the app one after the other (A on 3100, B on 3101, then each quizspace@<port>, so
# the others always answer) and checks the home page of each; if that fails it switches straight back.
# The Oracle machine (docs/oracle-expansion.md), which takes visitors first, runs the very same build: it is copied there and
# switched over just before Hostinger (deploy/vps/oracle/ship.sh, switch.sh). If anything goes wrong there, its two copies are stopped
# and Hostinger takes every visitor, as before Oracle existed; the two machines never run different releases.
# Needs the SSH key ~/.ssh/quizspace_vps (see docs/hosting-vps.md). Uncommitted changes are NOT deployed.
set -euo pipefail

HOST="${VPS_HOST:-62.72.29.5}"
KEY="${VPS_KEY:-$HOME/.ssh/quizspace_vps}"
ssh_() { ssh -i "$KEY" -o IdentitiesOnly=yes -o BatchMode=yes "root@$HOST" "$@"; }

if [ "${1:-}" = "rollback" ]; then
  # A release ending in -selfhosted runs on our own Supabase, any other on the cloud project (QS_ENV below). Going back from one to the
  # other would point the site at a database that no longer takes changes, so it is only done when asked for, by the move's undo.
  [ -z "${2:-}" ] || [ "${2:-}" = --switch-backend ] || { echo "usage: deploy.sh rollback [--switch-backend]"; exit 1; }
  ssh_ "SWITCH=${2:-} bash -s" <<'ROLLBACK'
        set -e; cd /srv/quizspace/releases
        backend() { case "$1" in *-selfhosted) echo selfhosted ;; *) echo cloud ;; esac; }
        cur=$(basename "$(readlink -f /srv/quizspace/current)")
        want=$(backend "$cur")
        [ "$SWITCH" = --switch-backend ] && { [ "$want" = cloud ] && want=selfhosted || want=cloud; }
        prev=$(ls -1t | grep -v "^$cur$" | while read -r r; do [ "$(backend "$r")" = "$want" ] && echo "$r"; done | head -1 || true)
        [ -n "$prev" ] || { echo "no earlier release on the $want database to go back to"; exit 1; }
        ln -sfn "/srv/quizspace/releases/$prev" /srv/quizspace/current && chown -h quiz:quiz /srv/quizspace/current
        for unit in quizspace quizspace-b $(systemctl list-units --all --no-legend --plain 'quizspace@*.service' | awk '{print $1}' | sort -V); do
          systemctl restart "$unit" && sleep 8
        done
        echo "rolled back from $cur to $prev"
ROLLBACK
  # Oracle follows onto the same release, or is stopped if it does not have it (then Hostinger takes everyone).
  now=$(ssh_ 'basename "$(readlink -f /srv/quizspace/current)"')
  ssh_ "bash -s -- $now" < "$(dirname "$0")/oracle/switch.sh" || [ $? = 3 ] || echo "warning: Oracle is out of rotation (see above)"
  exit 0
fi

cd "$(git rev-parse --show-toplevel)"
SHA=$(git rev-parse --short HEAD)
git diff --quiet HEAD -- || echo "warning: uncommitted changes are not part of this deploy"
# QS_ENV names the settings file (in /srv/quizspace/shared on each machine) this release is built and run with: .env.local, or
# .env.selfhosted for our own Supabase (docs/self-hosted-supabase.md). A release built with other settings is a release of its own,
# so switching releases switches the settings with them, and a rollback brings both back together.
# Without QS_ENV, the file the server names in shared/env-default (written by the move, deploy/supabase/move.sh), else .env.local: so
# after the move a plain deploy stays on our own Supabase.
ENV_FILE="${QS_ENV:-$(ssh_ 'cat /srv/quizspace/shared/env-default 2>/dev/null' || true)}"
ENV_FILE="${ENV_FILE:-.env.local}"
case "$ENV_FILE" in
  .env.local) RELEASE="$SHA" ;;
  .env.selfhosted) RELEASE="$SHA-selfhosted" ;;
  *) echo "QS_ENV must be .env.local or .env.selfhosted"; exit 1 ;;
esac
ssh_ "[ -f /srv/quizspace/shared/$ENV_FILE ]" || { echo "/srv/quizspace/shared/$ENV_FILE does not exist on the server"; exit 1; }
echo "deploying $RELEASE: $(git log -1 --format=%s)"

ssh_ "[ -f /srv/quizspace/releases/$RELEASE/.built ]" 2>/dev/null && BUILT=1 || BUILT=0
if [ "$BUILT" = 0 ]; then
  if [ -n "${QS_PREBUILT:-}" ]; then
    # Built on GitHub from this same commit: the source and the finished .next, as one archive.
    [ -f "$QS_PREBUILT" ] || { echo "QS_PREBUILT=$QS_PREBUILT does not exist"; exit 1; }
    ssh_ "set -e; REL=/srv/quizspace/releases/$RELEASE; rm -rf \$REL; mkdir -p \$REL; tar -xz -C \$REL; [ -f \$REL/.next/BUILD_ID ] || { echo 'the archive has no build in it'; exit 1; }; ln -sf /srv/quizspace/shared/$ENV_FILE \$REL/.env.local; chown -R quiz:quiz \$REL" < "$QS_PREBUILT"
  else
  git archive --format=tar HEAD | ssh_ "set -e; REL=/srv/quizspace/releases/$RELEASE; rm -rf \$REL; mkdir -p \$REL; tar -x -C \$REL; ln -sf /srv/quizspace/shared/$ENV_FILE \$REL/.env.local; chown -R quiz:quiz \$REL"
  fi
  # The song catalogue for the study-music search (src/lib/music/catalogue.json) is built by a script and kept out of git. A copy
  # on this machine is sent to the server (and kept in shared/ for deploys from other machines); a release without any copy gets an
  # empty one, so the build never fails for want of it and the search simply finds nothing until a catalogue is sent.
  CAT=src/lib/music/catalogue.json
  if [ -f "$CAT" ]; then
    ssh_ "cat > /srv/quizspace/shared/catalogue.json.new && mv /srv/quizspace/shared/catalogue.json.new /srv/quizspace/shared/catalogue.json && chown quiz:quiz /srv/quizspace/shared/catalogue.json" < "$CAT"
  fi
  ssh_ "REL=/srv/quizspace/releases/$RELEASE; if [ -f /srv/quizspace/shared/catalogue.json ]; then cp /srv/quizspace/shared/catalogue.json \$REL/src/lib/music/catalogue.json; else echo '{\"builtAt\":\"\",\"count\":0,\"tags\":{},\"tracks\":[]}' > \$REL/src/lib/music/catalogue.json; fi; chown quiz:quiz \$REL/src/lib/music/catalogue.json"
  # Packages: when package-lock.json is the same as the running release's, its node_modules is reused as hard links (instant,
  # no download); only a change of packages runs npm ci. Build tools' caches inside it are dropped so they never write into the
  # running release's files.
  INSTALL='P=$(readlink -f /srv/quizspace/current 2>/dev/null); if [ -n "$P" ] && [ -d "$P/node_modules" ] && cmp -s "$P/package-lock.json" package-lock.json; then cp -al "$P/node_modules" node_modules && rm -rf node_modules/.cache && echo "packages: unchanged since $(basename "$P"), reused"; else npm ci --no-audit --no-fund --loglevel=error; fi'
  # The machine is shared and nearly full (on 2026-12-26 a build took its last memory and other sites' processes were killed): the build
  # starts only with room to spare, uses two page workers (CIRCLE_NODE_TOTAL, read by Next.js) and no swap, and is the first thing the
  # kernel ends if memory runs out all the same.
  FREE=$(ssh_ "awk '/MemAvailable/ {print int(\$2/1024)}' /proc/meminfo")
  if [ -n "${QS_PREBUILT:-}" ]; then
    # Nothing is built here: only the packages are put in place (reused from the running release when package-lock.json is the same).
    [ "$FREE" -ge 2000 ] || { echo "only $FREE MB of memory free on the server, installing a prebuilt release needs 2000: nothing was changed"; exit 1; }
    ssh_ "systemd-run --wait --collect --pipe --unit=quizspace-install-$RELEASE -p User=quiz -p MemoryMax=1800M -p MemorySwapMax=0 -p OOMScoreAdjust=1000 -p CPUQuota=200% -p Nice=19 -p WorkingDirectory=/srv/quizspace/releases/$RELEASE -p Environment=HOME=/srv/quizspace /bin/bash -c '$INSTALL && touch .built'"
  else
  [ "$FREE" -ge 7000 ] || { echo "only $FREE MB of memory free on the server, the build needs 7000: nothing was changed"; exit 1; }
  ssh_ "systemd-run --wait --collect --pipe --unit=quizspace-build-$RELEASE -p User=quiz -p MemoryMax=4500M -p MemorySwapMax=0 -p OOMScoreAdjust=1000 -p Environment=CIRCLE_NODE_TOTAL=3 -p CPUQuota=300% -p Nice=19 -p WorkingDirectory=/srv/quizspace/releases/$RELEASE -p Environment=HOME=/srv/quizspace -p Environment=NODE_OPTIONS=--max-old-space-size=2560 /bin/bash -c '$INSTALL && npm run build && touch .built'"
  fi
fi

# The hashed script and style files of this release join the pool Caddy serves them from, beside those of earlier releases (see
# deploy/vps/static-pool.sh). Done before the switch, so the files exist from the first request. A failure here does not stop the
# deploy: Caddy falls back to the app for any file the pool lacks.
ssh_ "bash -s -- $RELEASE" < "$(dirname "$0")/static-pool.sh" || echo "warning: the static pool was not updated (the site is unaffected)"

# The same release on the Oracle machine: copied and installed while both machines still serve the old one, then switched over just
# before Hostinger. A failure takes Oracle out of rotation (Hostinger serves everyone) and the deploy goes on.
ORACLE=1
ssh_ "bash -s -- $RELEASE" < "$(dirname "$0")/oracle/ship.sh" || {
  rc=$?
  ORACLE=0
  # Only when the site is about to switch: a release merely prepared changes nothing, and Oracle keeps serving the one it runs.
  if [ "$rc" != 3 ] && [ "${1:-}" != prepare ]; then
    echo "warning: the release could not be copied to Oracle: taking Oracle out of rotation"
    ssh_ "bash -s -- --stop" < "$(dirname "$0")/oracle/switch.sh" || true
  fi
}
if [ "${1:-}" = prepare ]; then
  [ "$ORACLE" = 1 ] && echo "prepared $RELEASE: built here and installed on Oracle; not switched (deploy again with the same QS_ENV to switch)" \
    || echo "prepared $RELEASE here only: NOT on Oracle (see above); not switched"
  exit 0
fi
HPREV=$(ssh_ 'basename "$(readlink -f /srv/quizspace/current)"')
if [ "$ORACLE" = 1 ]; then
  ssh_ "bash -s -- $RELEASE" < "$(dirname "$0")/oracle/switch.sh" || { ORACLE=0; echo "warning: Oracle is out of rotation (see above); the deploy goes on for Hostinger"; }
fi

if ! ssh_ "set -e
  PREV=\$(readlink -f /srv/quizspace/current || true)
  ln -sfn /srv/quizspace/releases/$RELEASE /srv/quizspace/current && chown -h quiz:quiz /srv/quizspace/current
  # Every copy on this machine, in port order: A, B, and each extra copy enabled (quizspace@<port>, deploy/vps/quizspace@.service).
  COPIES=\"quizspace:3100 quizspace-b:3101\"
  for u in \$(systemctl list-units --all --no-legend --plain 'quizspace@*.service' | awk '{print \$1}' | sort -V); do
    p=\${u#quizspace@}; COPIES=\"\$COPIES \${u%.service}:\${p%.service}\"
  done
  for unit_port in \$COPIES; do
    unit=\${unit_port%%:*}; port=\${unit_port##*:}
    systemctl restart \$unit
    for i in \$(seq 1 30); do
      code=\$(curl -s -o /dev/null -m 5 -w '%{http_code}' -H 'Host: quizspacee.com' http://127.0.0.1:\$port/ || true)
      # The first music search of a copy reads the song catalogue (several seconds): done here, so no student waits for it.
      [ \"\$code\" = 200 ] && { echo \"\$unit (port \$port) answers 200\"; curl -s -o /dev/null -m 90 -H 'Host: quizspacee.com' 'http://127.0.0.1:'\$port'/api/music/search?q=warm' || true; break; }
      sleep 2
      if [ \$i = 30 ]; then
        echo \"the new release did not come up on \$unit: going back\"
        [ -n \"\$PREV\" ] && ln -sfn \"\$PREV\" /srv/quizspace/current && chown -h quiz:quiz /srv/quizspace/current && systemctl restart \$(for c in \$COPIES; do echo \${c%%:*}; done)
        exit 1
      fi
    done
  done
  echo \"every copy here answers 200 (\$(echo \$COPIES | wc -w) of them): deploy ok\"
  ls -1dt /srv/quizspace/releases/*/ | tail -n +4 | xargs -r rm -rf   # keep the newest three"; then
  # Hostinger went back to the release before: Oracle goes back with it (or out of rotation if it does not have that one).
  [ "$ORACLE" = 1 ] && { ssh_ "bash -s -- $HPREV" < "$(dirname "$0")/oracle/switch.sh" || true; }
  exit 1
fi
# Cloudflare may hold copies of pages from before this release (cache rules, deploy/cloudflare/README.md): clear them now that the new
# release answers, so everyone sees it at the same moment. Done from the server, with the token the app itself holds, so it does not
# depend on who is deploying; if the server has no token, from this machine's token. Never stops the deploy.
purged=0
if ssh_ "bash -s" < "$(dirname "$0")/purge-edge.sh"; then
  purged=1
elif [ -n "${CLOUDFLARE_PURGE_TOKEN:-}" ] || grep -qs '^CLOUDFLARE_PURGE_TOKEN=' .env.local; then
  { npx --no-install tsx scripts/cloudflare/purge.mts --prefix=/ --apply \
    || npx --no-install tsx scripts/cloudflare/purge.mts --everything --apply; } && purged=1
fi
if [ "$purged" = 0 ]; then
  echo "warning: Cloudflare was NOT purged (no token on the server or here, or it refused): its copies of pages expire by themselves, a day at the longest. Only matters once cache rules are on."
fi
if [ "$ORACLE" = 1 ]; then
  echo "live: https://quizspacee.com (release $RELEASE, on Oracle and Hostinger)"
else
  echo "live: https://quizspacee.com (release $RELEASE, on Hostinger only)"
fi
