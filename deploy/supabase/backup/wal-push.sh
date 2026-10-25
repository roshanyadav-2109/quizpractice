#!/usr/bin/env bash
# Oracle (qs-wal-push.service): sends every WAL file the database finishes to R2, encrypted (WAL-G), then removes it here, in order.
# One that cannot be sent (R2 unreachable) stays and is tried again; meanwhile the files wait here, nothing is lost
# (docs/self-hosted-supabase.md). With the nightly full backup this lets the database be restored to any minute.
set -u
DIR=/srv/supabase/volumes/wal-archive
while true; do
  for f in $(ls -1 "$DIR" 2>/dev/null | grep -v '\.part$' | sort); do
    if wal-g wal-push "$DIR/$f"; then
      rm -f "$DIR/$f"
    else
      echo "could not send $f to R2; trying again shortly"
      break
    fi
  done
  sleep 5
done
