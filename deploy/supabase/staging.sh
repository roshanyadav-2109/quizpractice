#!/usr/bin/env bash
# Oracle: a test copy of the site on a prepared release (docs/self-hosted-supabase.md), to try a release for our own Supabase before
# the switch. It listens on 127.0.0.1:3190 only (from the laptop: ssh -L 3190:127.0.0.1:3190 ubuntu@130.210.45.46) and is never in
# Caddy's rotation. It tells no other copy and not Cloudflare about anything, and has no YouTube or payment keys: its settings are
# the release's own (.env.selfhosted) with those emptied, which Next.js then leaves empty.
#
#   staging.sh start <release>   |   staging.sh stop
set -euo pipefail
case "${1:-}" in
  start)
    REL="/srv/quizspace/releases/${2:?usage: staging.sh start <release>}"
    [ -f "$REL/.built" ] || { echo "$REL is not installed"; exit 1; }
    systemctl stop quizspace-staging 2>/dev/null || true
    blank=()
    for name in APP_PEER_URLS CLOUDFLARE_PURGE_TOKEN YOUTUBE_API_KEY YOUTUBE_API_UPLOADS YOUTUBE_OAUTH_CLIENT_ID YOUTUBE_OAUTH_CLIENT_SECRET \
      YOUTUBE_TOKEN_KEY CASHFREE_APP_ID CASHFREE_SECRET_KEY; do
      blank+=(-p "Environment=$name=")
    done
    systemd-run --unit=quizspace-staging --collect --quiet -p User=quiz -p WorkingDirectory="$REL" -p MemoryMax=1536M -p Nice=10 \
      -p Environment=NODE_ENV=production -p Environment=HOME=/srv/quizspace -p Environment=NODE_OPTIONS=--max-old-space-size=1024 \
      "${blank[@]}" /usr/bin/node node_modules/next/dist/bin/next start -p 3190 -H 127.0.0.1
    for _ in $(seq 1 45); do
      [ "$(curl -s -o /dev/null -m 5 -w '%{http_code}' -H 'Host: quizspacee.com' http://127.0.0.1:3190/robots.txt || true)" = 200 ] \
        && { echo "staging copy on $(basename "$REL") answers at 127.0.0.1:3190"; exit 0; }
      sleep 2
    done
    echo "the staging copy did not come up"; journalctl -u quizspace-staging -n 30 --no-pager; exit 1
    ;;
  stop)
    systemctl stop quizspace-staging 2>/dev/null || true
    echo "staging copy stopped"
    ;;
  *) echo "usage: staging.sh start <release> | stop"; exit 1 ;;
esac
