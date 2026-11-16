#!/usr/bin/env bash
# deploy/numbers/install.sh hostinger|oracle
#
# Run as root on that machine from a copy of this folder (for hostinger, with supabase/migrations/0081_site_numbers.sql copied
# next to this file). Safe to run again: it keeps the key and the database password it finds. See README.md, also for the undo.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)

case "${1:-}" in
hostinger)
  # The database's own client: four small packages, no service. needrestart is held back so that nothing else is restarted.
  command -v psql >/dev/null || NEEDRESTART_SUSPEND=1 DEBIAN_FRONTEND=noninteractive \
    apt-get install -y --no-install-recommends postgresql-client >/dev/null
  getent passwd qsnumbers >/dev/null || useradd --system --no-create-home --shell /usr/sbin/nologin qsnumbers
  install -d -m 755 /srv/qs-numbers
  install -m 644 "$HERE/qs-numbers-serve.py" "$HERE/qs-numbers-files.py" /srv/qs-numbers/
  install -d -m 700 /etc/qs-numbers
  [ -s /etc/qs-numbers/key ] || (umask 077; openssl rand -hex 32 > /etc/qs-numbers/key)

  # The function and the role (the role is made without a login).
  docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -q < "$HERE/0081_site_numbers.sql"
  # Its password, once. The database is handed the password's SCRAM verifier, so the password itself is never in a statement or a log.
  if [ ! -s /etc/qs-numbers/pgpass ]; then
    python3 - <<'PY' | docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -q
import base64, hashlib, hmac, os, secrets
password = secrets.token_hex(24)
salt = os.urandom(16)
salted = hashlib.pbkdf2_hmac('sha256', password.encode(), salt, 4096)
stored = hashlib.sha256(hmac.new(salted, b'Client Key', 'sha256').digest()).digest()
server = hmac.new(salted, b'Server Key', 'sha256').digest()
b64 = lambda b: base64.b64encode(b).decode()
old = os.umask(0o077)
with open('/etc/qs-numbers/pgpass', 'w') as f:
    f.write('*:*:postgres:qs_numbers:%s\n' % password)
os.umask(old)
print("alter role qs_numbers login password 'SCRAM-SHA-256$4096:%s$%s:%s';" % (b64(salt), b64(stored), b64(server)))
PY
  fi
  chmod 600 /etc/qs-numbers/key /etc/qs-numbers/pgpass

  install -m 644 "$HERE/qs-numbers.service" "$HERE/qs-numbers-files.socket" "$HERE/qs-numbers-files@.service" \
    "$HERE/qs-numbers-db.socket" "$HERE/qs-numbers-db.service" /etc/systemd/system/
  systemctl daemon-reload
  systemctl enable --now qs-numbers-files.socket qs-numbers-db.socket >/dev/null
  systemctl enable qs-numbers.service >/dev/null
  systemctl restart qs-numbers.service
  # One door in this machine's firewall: the Oracle machine's private address, to this one port, on the private link only.
  ufw status | grep -q '9391/tcp on wg0' || ufw allow in on wg0 from 10.66.0.2 to 10.66.0.1 port 9391 proto tcp \
    comment 'qs-numbers: counts for the owner (deploy/numbers)' >/dev/null
  sleep 1
  systemctl is-active qs-numbers.service qs-numbers-files.socket qs-numbers-db.socket
  ;;
oracle)
  [ -s /etc/qs-numbers/key ] || { echo 'First put the key from the Quiz Space machine in /etc/qs-numbers/key (root, 600).' >&2; exit 1; }
  chmod 700 /etc/qs-numbers && chmod 600 /etc/qs-numbers/key
  install -d -m 755 /usr/local/lib/qs-numbers
  install -m 644 "$HERE/qs-numbers-relay.py" /usr/local/lib/qs-numbers/
  install -m 755 "$HERE/qs-numbers" /usr/local/bin/qs-numbers
  install -m 644 "$HERE/qs-numbers-relay.socket" "$HERE/qs-numbers-relay@.service" /etc/systemd/system/
  systemctl daemon-reload
  systemctl enable --now qs-numbers-relay.socket >/dev/null
  systemctl is-active qs-numbers-relay.socket
  ;;
*)
  echo "usage: $0 hostinger|oracle" >&2
  exit 2
  ;;
esac
