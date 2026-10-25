#!/usr/bin/env bash
# Oracle: compares our database's fingerprint with the cloud's from the copy (docs/self-hosted-supabase.md). Exit 0 only when every
# differing line is one expected-differences.txt names (and, after a rehearsal, the users-sheet hook load.sh emptied).
#
#   verify.sh /srv/supabase/copy/<name> [--rehearsal]
set -euo pipefail
IN="${1:?usage: verify.sh <folder> [--rehearsal]}"
HERE="$(cd "$(dirname "$0")" && pwd)"
[ -s "$IN/fingerprint.cloud.txt" ] || { echo "missing $IN/fingerprint.cloud.txt"; exit 1; }
docker exec -i supabase-db psql -U supabase_admin -d postgres -qAt -v ON_ERROR_STOP=1 < "$HERE/fingerprint.sql" > "$IN/fingerprint.ours.txt"
differing=$(diff "$IN/fingerprint.cloud.txt" "$IN/fingerprint.ours.txt" | grep '^[<>] ' || true)
unexpected=$(printf '%s\n' "$differing" | grep -v '^$' | grep -Fxv -f <(grep '^[<>] ' "$HERE/expected-differences.txt") || true)
if [ "${2:-}" = --rehearsal ]; then
  unexpected=$(printf '%s\n' "$unexpected" | grep -v '^$' | grep -v '^< rows public\.sheet_hook ' | grep -Fxv '> rows public.sheet_hook 0 0' || true)
  # While the cloud takes changes (a rehearsal), a counter that numbers new rows can move on after the snapshot: PostgreSQL never
  # takes a counter's step back, so a snapshot cannot hold it, and the copy writes each counter as read a moment before the
  # fingerprint. Ours behind the cloud is then right (above every copied row, which the row lines prove). During the move the
  # cloud is read-only, its counters cannot move, and every line must be equal.
  unexpected=$(printf '%s\n' "$unexpected" | grep -v '^$' | awk '
    /^[<>] sequence / { key = $3; val = $5 + 0; if ($1 == "<") cloud[key] = val; else ours[key] = val; line[$1 key] = $0; next }
    { print }
    END { for (k in cloud) if ((k in ours) && ours[k] <= cloud[k]) continue; else { print line["<" k]; if (k in ours) print line[">" k] }
          for (k in ours) if (!(k in cloud)) print line[">" k] }' || true)
fi
lines=$(wc -l < "$IN/fingerprint.ours.txt")
if [ -n "$unexpected" ]; then
  echo "NOT THE SAME: $(printf '%s\n' "$unexpected" | wc -l) unexpected differing lines (of $lines compared):"
  printf '%s\n' "$unexpected" | cut -c1-220 | head -40
  exit 1
fi
echo "the same: $lines lines compared, $(printf '%s\n' "$differing" | grep -c '^[<>]' || true) differing lines, all expected"
