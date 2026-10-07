#!/usr/bin/env bash
# Keeps /srv/quizspace-static-pool (beside /srv/quizspace, not inside it: that folder is private to the app's user and Caddy runs as another): the hashed script, style and font files (.next/static) of this release AND of the releases
# before it, side by side. Caddy serves /_next/static/* from it first (deploy/vps/quizspace.caddy, "pooled"), so a page that a cache
# in front of the site (Cloudflare) kept before a deploy, and that still names the old build's files, keeps working until it expires
# instead of loading with missing scripts. File names carry a hash of their content, so two releases never disagree about a name.
#
#   static-pool.sh <release>            run on the server by deploy.sh; ROOT (default /srv/quizspace) and POOL can be set for a test
#
# Adds what is new, refreshes the time of what is still in use, removes what no release has used for 30 days.
set -euo pipefail

ROOT="${ROOT:-/srv/quizspace}"
RELEASE="${1:?usage: static-pool.sh <release>}"
SRC="$ROOT/releases/$RELEASE/.next/static"
POOL="${POOL:-/srv/quizspace-static-pool}"
DST="$POOL/_next/static"

[ -d "$SRC" ] || { echo "static pool: $SRC does not exist (was the release built?)" >&2; exit 1; }
mkdir -p "$DST"

added=0
while IFS= read -r -d '' file; do
  name="${file#./}"
  target="$DST/$name"
  if [ -e "$target" ]; then
    touch -c "$target"          # still in use: its 30 days start again
  else
    mkdir -p "$(dirname "$target")"
    cp -p "$SRC/$name" "$target.tmp.$$"
    mv "$target.tmp.$$" "$target"   # appears whole or not at all
    added=$((added + 1))
  fi
done < <(cd "$SRC" && find . -type f -print0)

find "$POOL" -type f -mtime +30 -delete
find "$POOL" -mindepth 1 -type d -empty -delete
chmod -R a+rX "$POOL"
echo "static pool: $added new file(s) from $RELEASE, $(find "$POOL" -type f | wc -l | tr -d ' ') in all"
