#!/usr/bin/env bash
# Sets this server up to keep 180 days of its logs (docs/server-logs.md). Run as root from a copy of this folder:
#
#   install.sh hostinger    the Hostinger server: Caddy's and Docker's logs archived, the journal, /var/log, the daily summary
#   install.sh oracle       the Oracle machine: Docker's logs (the database's) archived, the journal, /var/log
#
# Safe to run again. Nothing that serves visitors is restarted: Caddy, the app copies, fail2ban and the containers are not touched.
# Every system file it changes is copied first to /root/log-setup-backup-<time>/, and the logrotate changes are undone by
# themselves if logrotate does not accept them. Undo it all: see "Undo" in docs/server-logs.md.
set -euo pipefail

WHERE=${1:?usage: install.sh hostinger|oracle}
HERE=$(cd "$(dirname "$0")" && pwd)
case "$WHERE" in
  hostinger) CAP=40 FREE=20 ;;
  oracle) CAP=20 FREE=15 ;;
  *) echo "usage: install.sh hostinger|oracle" >&2; exit 2 ;;
esac
[ "$(id -u)" = 0 ] || { echo "run as root" >&2; exit 2; }
BACKUP=/root/log-setup-backup-$(date +%Y%m%d-%H%M%S)
mkdir -p "$BACKUP"

# 1. The archive and the script that fills it, every minute.
install -d -m 750 -o root -g root /var/lib/quizspace-logs
install -m 755 "$HERE/qs-log-archive.py" /usr/local/sbin/qs-log-archive
install -m 644 "$HERE/qs-log-archive.service" "$HERE/qs-log-archive.timer" /etc/systemd/system/
printf 'QS_LOG_CAP_GB=%s\nQS_LOG_KEEP_FREE_GB=%s\n' "$CAP" "$FREE" > /etc/default/qs-log-archive
if [ "$WHERE" = hostinger ]; then
  install -m 755 "$HERE/qs-log-summary.py" /usr/local/sbin/qs-log-summary
  install -m 644 "$HERE/qs-log-summary.service" "$HERE/qs-log-summary.timer" /etc/systemd/system/
fi

# 2. The system journal: 180 days, capped (journald-<where>.conf). /etc/systemd/journald.conf itself is not changed.
install -d -m 755 /etc/systemd/journald.conf.d
target=/etc/systemd/journald.conf.d/60-quizspace-180-days.conf
[ -f "$target" ] && cp -p "$target" "$BACKUP/"
install -m 644 "$HERE/journald-$WHERE.conf" "$target"

# 3. The text logs in /var/log: weekly ones keep 26 weeks instead of 4, the monthly login records 6 months instead of 1.
# logrotate's own check is run before and after: only an error the change brings undoes it (one already there does not).
errors() { logrotate --debug /etc/logrotate.conf 2>&1 | grep -ci '^error' || true; }
before=$(errors)
changed=()
for f in rsyslog fail2ban ufw btmp wtmp; do
  file=/etc/logrotate.d/$f
  [ -f "$file" ] || continue
  cp -p "$file" "$BACKUP/logrotate.d-$f"
  case $f in
    btmp|wtmp) sed -i -E 's/^([[:space:]]*)rotate 1[[:space:]]*$/\1rotate 6/' "$file" ;;
    *) sed -i -E 's/^([[:space:]]*)rotate 4[[:space:]]*$/\1rotate 26/' "$file" ;;
  esac
  cmp -s "$file" "$BACKUP/logrotate.d-$f" || changed+=("$f")
done
logrotate --debug /etc/logrotate.conf >"$BACKUP/logrotate-check.txt" 2>&1 || true
if [ "$(errors)" -gt "$before" ]; then
  for f in rsyslog fail2ban ufw btmp wtmp; do
    [ -f "$BACKUP/logrotate.d-$f" ] && cp -p "$BACKUP/logrotate.d-$f" "/etc/logrotate.d/$f"
  done
  echo "logrotate did not accept the change: put back as it was (see $BACKUP/logrotate-check.txt)" >&2
  exit 1
fi
echo "logrotate: ${changed[*]:-nothing new} changed"

# 4. Start. The journal re-reads its settings without a restart.
systemctl daemon-reload
systemctl reload systemd-journald
systemctl enable --now qs-log-archive.timer
[ "$WHERE" = hostinger ] && systemctl enable --now qs-log-summary.timer
echo "done; copies of the changed files in $BACKUP"
