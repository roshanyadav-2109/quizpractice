#!/usr/bin/env bash
# Runs on the Hostinger server (qs-oracle-watch.service): notices within about 3 s that the Oracle machine has stopped answering
# through the tunnel (the machine gone, the tunnel cut) and cuts Caddy's open connections to it (docs/oracle-expansion.md).
#
# Caddy's own checks only stop new visitors going there. A request it had already sent on an open connection would wait for an
# answer that never comes; once the connection is cut, Caddy sends a page request (GET) again to the copies on Hostinger at once.
# A stopped or restarting copy needs none of this: its machine refuses the connection and Caddy moves on by itself.
set -u

ORACLE=10.66.0.2
MISSES_TO_ACT=3
misses=0
while true; do
  if ping -c 1 -W 1 -q "$ORACLE" >/dev/null 2>&1; then
    [ "$misses" -ge "$MISSES_TO_ACT" ] && echo "Oracle answers again"
    misses=0
    sleep 0.5
    continue
  fi
  misses=$((misses + 1))
  if [ "$misses" -ge "$MISSES_TO_ACT" ]; then
    open=$(ss -Htn state established dst "$ORACLE" | wc -l)
    if [ "$open" -gt 0 ]; then
      ss -K -tn dst "$ORACLE" >/dev/null 2>&1 || true
      echo "Oracle silent for $misses checks: cut $open open connections to it"
    fi
  fi
done
