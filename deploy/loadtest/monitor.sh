#!/bin/bash
# Every 10 s for 30 min: CPU busy % of the whole machine and CPU % by process group (from top), into /root/lt/monitor.log.
mkdir -p /root/lt
end=$(( $(date +%s) + 1800 ))
while [ "$(date +%s)" -lt "$end" ]; do
  top -b -d 10 -n 2 -w 200 | awk -v t="$(date -u +%T)" '
    /^top -/ { blk++ }
    blk == 2 && /^%Cpu/ { n = split($0, a, ","); for (i = 1; i <= n; i++) if (a[i] ~ / id/) { gsub(/[^0-9.]/, "", a[i]); idle = a[i] } }
    blk == 2 && $1 ~ /^[0-9]+$/ {
      c = $12
      if (c ~ /next-server|node/) c = "site"; else if (c ~ /postgres/) c = "postgres"; else if (c ~ /java|jicofo|jvb|prosody/) c = "jitsi"
      else if (c ~ /caddy/) c = "caddy"; else if (c ~ /kong|nginx/) c = "kong"; else if (c ~ /postgrest/) c = "postgrest"
      else if (c ~ /auth|gotrue/) c = "gotrue"; else if (c ~ /sshd/) c = "sshd"; else c = "other"
      s[c] += $9
    }
    END { printf "%s busy %3.0f%% |", t, 100 - idle; for (k in s) if (s[k] >= 3) printf " %s %.0f", k, s[k]; print "" }' >> /root/lt/monitor.log
done
