# Backend dashboard: backend.quizspacee.com

One page in the Supabase dashboard's style with what the cloud dashboard used to show:
- the site copies, both machines' CPU, memory and disk, and requests a minute with their timing;
- the database (size, connections, transactions, cache, replication, the slowest queries and the largest tables) and accounts;
- the standby, the backups and Jitsi.

It shows 24 hours of history and refreshes every 30 s, at **backend.quizspacee.com/monitor**. The address itself opens
**Supabase Studio**, our own Supabase's dashboard (tables, SQL, users, policies; it can read and change everything). Studio runs on
Oracle on 127.0.0.1:3010. `qs-studio-tunnel.service` there makes it reachable on the tunnel address 10.66.0.2:3010, and Oracle's
iptables admit that port only from 10.66.0.1 on `wg0`, before the final REJECT. So only Hostinger's Caddy reaches it, never the
internet. Without the address: `ssh -L 3010:127.0.0.1:3010 ubuntu@130.210.45.46`.

**Only `desk@unknowniitians.com`** gets in. Cloudflare Access asks for a sign-in (a one-time code by email) before anything reaches
the server. Caddy then lets a request through only if `access-check.mjs` finds Cloudflare's signed pass on it: the team's key, this
application's AUD tag, not expired, that email. The server answers only Cloudflare (the same origin lock as the site). Until Access
is set up (`CF_TEAM`, `CF_AUD` in `/srv/qs-monitor/access.env`), everyone gets 403.

| File | On Hostinger | What |
|---|---|---|
| `collect.py` | `/srv/qs-monitor/` | once a minute (`qs-monitor.timer`): every figure into `www/data.json`; Oracle's through the tunnel |
| `oracle.sh` | `/srv/qs-monitor/` | sent to Oracle by the collector: the machine's and the database's figures (backups from R2 every 10 min) |
| `index.html` | `/srv/qs-monitor/www/` | the page; Caddy serves it (`backend.quizspacee.com` in `deploy/vps/quizspace.caddy`) |
| `access-check.mjs` | `/srv/qs-monitor/` | `qs-monitor-access.service` on 127.0.0.1:3021, Caddy's `forward_auth` |
| `qs-studio-tunnel.service` | Oracle, `/etc/systemd/system/` | Studio on the tunnel address for Hostinger's Caddy (socat) |

Cost: one collection a minute takes about half a second of one core (well under 1% of the VPS) plus a few millisecond queries on
the database. The page costs nothing until it is opened.

**Setting up Access** (once): in Cloudflare Zero Trust, a self-hosted application for `backend.quizspacee.com` with one Allow
policy, *Emails: desk@unknowniitians.com*, and the One-time PIN login. Then on Hostinger write `CF_TEAM=<team>.cloudflareaccess.com`
and `CF_AUD=<the application's AUD tag>` into `/srv/qs-monitor/access.env` and run `systemctl restart qs-monitor-access`.
