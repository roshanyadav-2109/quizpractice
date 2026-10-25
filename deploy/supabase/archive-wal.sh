#!/bin/sh
# PostgreSQL's archive_command (docs/self-hosted-supabase.md): puts each finished WAL file in /wal-archive, from where the host's
# qs-wal-push sends it to R2, encrypted. Postgres keeps the file until this succeeds, so nothing is lost if R2 is unreachable.
# A file already there with the same content counts as archived (after a restart); a different one is an error, never overwritten.
set -eu
src="$1"
name="$2"
dir=/wal-archive
if [ -f "$dir/$name" ]; then
  cmp -s "$src" "$dir/$name"
  exit $?
fi
cp "$src" "$dir/$name.part"
mv "$dir/$name.part" "$dir/$name"
