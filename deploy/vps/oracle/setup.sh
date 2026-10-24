#!/usr/bin/env bash
# One-time setup of the Oracle machine that carries Quiz Space first (docs/oracle-expansion.md). Run as root on it; safe to run again.
# It installs the same Node.js as the Hostinger server, the tunnel tools and fail2ban, a swap file, and the `quiz` user the app runs as.
# The tunnel itself, the firewall openings and the app's services are set up by the steps in deploy/vps/oracle/README.md.
set -euo pipefail

export DEBIAN_FRONTEND=noninteractive
NODE_VERSION=24.21.0-1nodesource1   # exactly what Hostinger runs: one build must behave the same on both machines

apt-get update -q
apt-get -y -q -o Dpkg::Options::=--force-confold full-upgrade
apt-get -y -q install wireguard-tools fail2ban rsync ca-certificates curl unattended-upgrades

# Node.js from NodeSource, as on Hostinger (its signing key is copied from there to /usr/share/keyrings/nodesource.gpg first).
cat > /etc/apt/sources.list.d/nodesource.sources <<'SRC'
Types: deb
URIs: https://deb.nodesource.com/node_24.x
Suites: nodistro
Components: main
Architectures: arm64
Signed-By: /usr/share/keyrings/nodesource.gpg
SRC
apt-get update -q
apt-get -y -q install --allow-downgrades "nodejs=$NODE_VERSION"
apt-mark hold nodejs

# 4 GB of swap: two copies of the app are given 4 GB of heap each on a 12 GB machine; swap is the margin, never the plan.
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 4G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
echo 'vm.swappiness=10' > /etc/sysctl.d/90-quizspace.conf
sysctl -q --system

# The app's own user and folders, as on Hostinger.
id quiz >/dev/null 2>&1 || useradd --system --home-dir /srv/quizspace --shell /usr/sbin/nologin quiz
mkdir -p /srv/quizspace/releases /srv/quizspace/shared
chown -R quiz:quiz /srv/quizspace
chmod 750 /srv/quizspace

systemctl enable --now fail2ban
node -v
