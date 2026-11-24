#!/usr/bin/env bash
# Oracle (qs-db-dump.timer, every night): a portable copy of the whole database (pg_dump, custom format) to R2, encrypted. The
# newest three are kept (thirty days of them until 2026-11-24, when R2 had filled to 9.5 GB). Unlike the WAL-G backups it restores
# on any machine, processor or later PostgreSQL (docs/self-hosted-supabase.md).
# Uploaded with curl's own S3 signing in one request, then checked: the copy only counts once R2 holds exactly as many bytes.
set -euo pipefail
name="$(date -u +%Y-%m-%dT%H%MZ).dump.enc"
work=$(mktemp -d /var/tmp/qs-dump.XXXXXX)
trap 'rm -rf "$work"' EXIT
docker exec supabase-db pg_dump -U supabase_admin -d postgres -Fc > "$work/db.dump"
openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:DUMP_PASSPHRASE -in "$work/db.dump" -out "$work/$name"
url="$AWS_ENDPOINT/quizspace-db-backups/dumps/$name"
sign=(--aws-sigv4 "aws:amz:auto:s3" --user "$AWS_ACCESS_KEY_ID:$AWS_SECRET_ACCESS_KEY")
code=$(curl -s -o /dev/null -w '%{http_code}' --retry 3 "${sign[@]}" -T "$work/$name" "$url")
[ "$code" = 200 ] || { echo "upload of $name failed: HTTP $code"; exit 1; }
stored=$(curl -s -I "${sign[@]}" "$url" | tr -d '\r' | awk -F': ' 'tolower($1)=="content-length"{print $2}')
local_size=$(stat -c %s "$work/$name")
[ "$stored" = "$local_size" ] || { echo "R2 holds $stored bytes of $name, expected $local_size"; exit 1; }
# The newest three dumps stay, this one included. Older ones go only now, with this one stored and checked. The names begin with
# the date and time, so sorting them puts the oldest first.
rclone lsf --files-only "r2:quizspace-db-backups/dumps" | sort | head -n -3 > "$work/old.txt"
if [ -s "$work/old.txt" ]; then rclone delete "r2:quizspace-db-backups/dumps" --files-from "$work/old.txt"; fi
echo "stored dumps/$name: $local_size bytes (database dump $(stat -c %s "$work/db.dump") bytes before encryption)"
