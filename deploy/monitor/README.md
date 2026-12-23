# Backend dashboard: backend.quizspacee.com

One page in the Supabase dashboard's style with what the cloud dashboard used to show:
- the site copies, both machines' CPU, memory and disk, and requests a minute with their timing;
- the database (size, connections, transactions, cache, replication, the slowest queries and the largest tables) and accounts;
- the standby, the backups and Jitsi.

It shows 24 hours of history and refreshes every 30 s, at **backend.quizspacee.com/monitor**. The address itself opens
**Supabase Studio**, our own Supabase's dashboard (tables, SQL, users, policies; it can read and change everything). Studio runs on
Hostinger on 127.0.0.1:3010 since the database moved there (2026-11-07; before, on Oracle through `qs-studio-tunnel.service`, now
stopped and disabled), so only Caddy reaches it, never the internet. Without the address: `ssh -L 3010:127.0.0.1:3010 root@62.72.29.5`.

At **backend.quizspacee.com/jarvis** is the owner's assistant's live page (what it is working on). It runs on Oracle; Caddy passes it on through
the private tunnel (10.66.0.2:3120) and adds the key in `/etc/caddy/jarvis-live.key`. Its code is in the `jarvis` repo.

**Only `desk@unknowniitians.com`** gets in. Cloudflare Access asks for a sign-in (a one-time code by email) before anything reaches
the server. Caddy then lets a request through only if `access-check.mjs` finds Cloudflare's signed pass on it: the team's key, this
application's AUD tag, not expired, that email. The server answers only Cloudflare (the same origin lock as the site). Until Access
is set up (`CF_TEAM`, `CF_AUD` in `/srv/qs-monitor/access.env`), everyone gets 403.

| File | On Hostinger | What |
|---|---|---|
| `collect.py` | `/srv/qs-monitor/` | once a minute (`qs-monitor.timer`): every figure into `www/data.json`; Oracle's through the tunnel |
| `oracle.sh` | `/srv/qs-monitor/` | run here for the database's figures and backups (R2 every 10 min), and sent to Oracle for its machine's |
| `index.html` | `/srv/qs-monitor/www/` | the page; Caddy serves it (`backend.quizspacee.com` in `deploy/vps/quizspace.caddy`) |
| `access-check.mjs` | `/srv/qs-monitor/` | `qs-monitor-access.service` on 127.0.0.1:3021, Caddy's `forward_auth` |
| `qs-studio-tunnel.service` | Oracle, `/etc/systemd/system/` | stopped and disabled since 2026-11-07 (Studio moved to Hostinger with the database) |

Cost: one collection a minute takes about half a second of one core (well under 1% of the VPS) plus a few millisecond queries on
the database. The page costs nothing until it is opened.

**Setting up Access** (once): in Cloudflare Zero Trust, a self-hosted application for `backend.quizspacee.com` with one Allow
policy, *Emails: desk@unknowniitians.com*, and the One-time PIN login. Then on Hostinger write `CF_TEAM=<team>.cloudflareaccess.com`
and `CF_AUD=<the application's AUD tag>` into `/srv/qs-monitor/access.env` and run `systemctl restart qs-monitor-access`.
