#!/usr/bin/env bash
# Clears Cloudflare's copies of this site's pages, run ON THE SERVER by deploy.sh (or by hand) with the token the app itself uses
# (CLOUDFLARE_PURGE_TOKEN in /srv/quizspace/shared/.env.local, a token that can only purge this zone's cache).
#
#   purge-edge.sh            exit 0 cleared; 3 no token configured on this server; 1 Cloudflare refused
#
# It clears everything under this host; if Cloudflare will not take a prefix, the whole zone (this is the only proxied site in it).
set -uo pipefail

ENV_FILE="${ENV_FILE:-/srv/quizspace/shared/.env.local}"
API="${CF_API_BASE:-https://api.cloudflare.com/client/v4}"
HOST="quizspace.unknowniitians.com"

value() { grep -E "^$1=" "$ENV_FILE" 2>/dev/null | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"; }
TOKEN="$(value CLOUDFLARE_PURGE_TOKEN)"
ZONE="$(value CLOUDFLARE_ZONE_ID)"
ZONE="${ZONE:-3eb55ad2f6e9fecf61485bc5e84d48b1}"

if [ -z "$TOKEN" ]; then
  echo "purge-edge: no CLOUDFLARE_PURGE_TOKEN in $ENV_FILE" >&2
  exit 3
fi

call() {
  curl -sS -m 15 -X POST "$API/zones/$ZONE/purge_cache" \
    -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" --data "$1"
}

if call "{\"prefixes\":[\"$HOST/\"]}" | grep -q '"success":true'; then
  echo "purge-edge: cleared Cloudflare's copies of $HOST"
  exit 0
fi
if call '{"purge_everything":true}' | grep -q '"success":true'; then
  echo "purge-edge: cleared Cloudflare's copies (whole zone)"
  exit 0
fi
echo "purge-edge: Cloudflare did not accept the purge" >&2
exit 1
