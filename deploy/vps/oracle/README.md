# The Oracle machine

Quiz Space's second machine: two more copies of the app, which take visitors first (docs/oracle-expansion.md). This folder holds what
runs there and the steps that set it up, so it can be rebuilt from nothing.

| What | Value |
|---|---|
| Machine | Oracle Cloud, tenancy `mtejash07`, region Mumbai (ap-mumbai-1), instance `quizspace-oracle-1` |
| Shape | VM.Standard.A1.Flex, 2 OCPU (ARM), 12 GB, 100 GB boot volume: inside Always Free (2 OCPU, 12 GB, 200 GB) |
| System | Ubuntu 26.04 (aarch64), Node.js 24.21.0 from NodeSource, held at that version (the same as Hostinger) |
| Public address | 130.210.45.46 (ephemeral: kept while the instance exists, lost if it is terminated) |
| Network | VCN `quizspace-vcn`, public subnet 10.0.0.0/24; security list: SSH from anywhere (key only), UDP 51820 from 62.72.29.5 only |
| Tunnel | WireGuard `wg0`: Hostinger 10.66.0.1, Oracle 10.66.0.2; Hostinger opens it (so Hostinger's firewall needed no opening) |
| App | `quizspace` (10.66.0.2:3100) and `quizspace-b` (10.66.0.2:3101) in `quizspace.slice` (10 GB), user `quiz`, `/srv/quizspace` as on Hostinger |
| Java runner | its own, on 127.0.0.1:4100, set up exactly as Hostinger's (deploy/java-runner/README.md), same key, plus `java-runner-arm64.conf` |

## Logging in

- From a laptop: `ssh -i ~/.ssh/quizspace_oracle ubuntu@130.210.45.46` (then `sudo`).
- From the Hostinger server, through the tunnel: `ssh -i /root/.ssh/quizspace_oracle_deploy root@10.66.0.2` (that key is accepted only
  from 10.66.0.1; deploy.sh uses it).

## Setup, in order

1. **Instance** (console): the shape and image above, the public subnet of `quizspace-vcn` (made with "VCN with internet connectivity"),
   a public IPv4 address, the public half of `~/.ssh/quizspace_oracle`.
2. **Base**: copy Hostinger's `/usr/share/keyrings/nodesource.gpg` there, then run `setup.sh` as root (packages, Node.js, swap, user).
3. **Tunnel**: a key pair on each side (`wg genkey > /etc/wireguard/qs.key`, private keys never leave their machine), then
   `/etc/wireguard/wg0.conf` on each (Oracle: `Address 10.66.0.2/24`, `ListenPort 51820`, peer = Hostinger's public key with
   `AllowedIPs 10.66.0.1/32`; Hostinger: `Address 10.66.0.1/24`, peer = Oracle's public key, `Endpoint 130.210.45.46:51820`,
   `AllowedIPs 10.66.0.2/32`, `PersistentKeepalive 25`), both `PostUp = wg set %i private-key /etc/wireguard/qs.key`, and
   `systemctl enable --now wg-quick@wg0`.
4. **Firewalls**:
   - Oracle's security list: ingress UDP 51820 from 62.72.29.5/32.
   - Oracle's own iptables (saved with `netfilter-persistent save`), before the final REJECT: UDP 51820 from 62.72.29.5; on `wg0`,
     TCP 22, 3100, 3101 from 10.66.0.1.
   - Hostinger's ufw: `allow in on wg0 from 10.66.0.2 to 10.66.0.1 port 3100,3101,4100 proto tcp`, and `port 3102,3103,3104,3105` for
     the extra copies (2026-10-26).
5. **The other way round**: the Oracle copies tell Hostinger's copies about changes, which listen on 127.0.0.1 only.
   `qs-tunnel@.service` on Hostinger (socat) puts ports 3100 to 3105 (and 4100, Hostinger's Java runner, kept as a spare) on
   10.66.0.1, for the tunnel alone: `systemctl enable --now qs-tunnel@3100 qs-tunnel@3101 qs-tunnel@4100`, and `qs-tunnel@3102` to
   `qs-tunnel@3105` for the extra copies.
6. **Deploy key**: `/root/.ssh/quizspace_oracle_deploy` on Hostinger; its public half in Oracle's `/root/.ssh/authorized_keys` with
   `from="10.66.0.1"`.
7. **Settings**: Oracle's `/srv/quizspace/shared/.env.local` is Hostinger's with two lines changed:
   `APP_PEER_URLS=http://10.66.0.2:3100,http://10.66.0.2:3101,http://10.66.0.1:3100,...,http://10.66.0.1:3105` (every copy) and
   `JAVA_RUNNER_URL=http://127.0.0.1:4100` (its own runner, step 12) (owner `quiz`, mode 600). Hostinger's `APP_PEER_URLS` lists the
   two Oracle copies too.
   **A setting changed on Hostinger has to be changed here as well.**
8. **Services**: `quizspace.service`, `quizspace-b.service`, `quizspace.slice` from this folder into `/etc/systemd/system/`, enabled.
   The first `deploy/vps/deploy.sh` puts a release there and starts them (`ship.sh`, `switch.sh`).
9. **Caddy** (`deploy/vps/quizspace.caddy`, `qs_app`): Oracle's copies in the list (first until 2026-10-26, last since, after
   Hostinger's six). Installed only once they answer.
10. **Watchdog** on Hostinger: `watch.sh` as `/usr/local/sbin/qs-oracle-watch`, `qs-oracle-watch.service` enabled. When Oracle misses
    3 pings through the tunnel it cuts Caddy's open connections to it, so requests already sent there go to Hostinger's copies.
11. **TCP**: `net.ipv4.tcp_slow_start_after_idle = 0` on both machines (Hostinger: `/etc/sysctl.d/90-quizspace-tunnel.conf`;
    Oracle: `/etc/sysctl.d/90-quizspace.conf`), so the connections Caddy keeps to Oracle stay at full speed between requests.
12. **Java runner**: the steps of deploy/java-runner/README.md as they are (the same `server.mjs`, service, slice, hardening and RAM
    disk; `/srv/java-runner/env` copied from Hostinger, so the app's `JAVA_RUNNER_KEY` fits both), then `java-runner-arm64.conf` as
    `/etc/systemd/system/java-runner.service.d/arm64.conf`: the service file names the x86 Java, and this machine is ARM.
    Sandbox checked on 2026-10-25 as on Hostinger: no network, the site's files invisible and nothing outside the job folder
    writable, heap blow-up, fork bomb and thread flood stopped, endless loop and output flood killed at the time limit, a 400 MB
    write refused by the RAM disk, job folders emptied after two minutes.

Checked from Oracle's address on 2026-10-25: Supabase, the YouTube Data API key, the Cloudflare purge token and the Java runner (through
the tunnel) all accept it.
