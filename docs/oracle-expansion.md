# Quiz Space on two machines: Hostinger first (8 cores), Oracle after

**Goal (owner, 2026-10-25):** more room for students, at no cost. Visitors go to the Oracle machine first; when it is full, the rest go
to Hostinger; if anything is wrong with Oracle, Hostinger takes everyone at once. Supabase (the database) and Jitsi stay where they
are. The machine itself and its setup: deploy/vps/oracle/README.md.

**Retired on 2026-11-07 (owner: "remove these two copies of quizspace we dont want it free the memory from it").** Both databases had
moved to Hostinger that morning (docs/self-hosted-supabase.md) and the Oracle machine now runs the owner's agent. Done:
- Caddy (`deploy/vps/quizspace.caddy`) lists Hostinger's six copies only; `APP_PEER_URLS` on Hostinger lists the six (each copy
  restarted, one at a time).
- On Oracle `quizspace`, `quizspace-b` and its `java-runner` are stopped and disabled (their files stay: `/srv/quizspace`,
  `/srv/java-runner`).
- On Hostinger `qs-tunnel@3100-3105`, `@4100`, `@8001` and `qs-oracle-watch` are stopped and disabled, and their ufw rules on `wg0`
  removed. The tunnel itself stays (SSP backups and the dashboard reach Oracle through it, by SSH).
- `/srv/quizspace/shared/oracle-retired` on Hostinger: while it exists, `deploy/vps/oracle/ship.sh` and `switch.sh` skip Oracle
  (exit 3) and `deploy.sh` goes on with Hostinger only. To bring the copies back: delete it, enable the units above, put the
  addresses back in Caddy and `APP_PEER_URLS`, and point Oracle's `SUPABASE_INTERNAL_URL` at a reachable gateway.

What follows describes the machine as it ran until then.

## How a visit travels

```
student → Cloudflare → Hostinger: Caddy ─┬─ Hostinger A, B, 3102-3105 (127.0.0.1:3100-3105) ┐ first (since 2026-10-26: 8 cores)
                                         ├─ Oracle copy 1 (10.66.0.2:3100)                  ┐ when Hostinger's are full or out,
                                         └─ Oracle copy 2 (10.66.0.2:3101)                  ┘ through the private tunnel
```

- **One way in.** Everything still enters through Hostinger's Caddy, so the origin lock, the scraper trap, fail2ban, the logs and the
  old address's redirects work exactly as before. Hostinger and Oracle are both in Mumbai, 3 ms apart through the tunnel.
- **Hostinger first, since 2026-10-26.** Caddy takes the first copy in the list that is up and not full. A copy with 6 requests in
  hand is full; the next one takes the request. Hostinger became an 8-core machine with six copies (docs/hosting-vps.md), so its copies
  come first and Oracle's take what they cannot: Oracle's two cores also run the database and the data API, which every page needs and
  which come first there. (From 2026-10-25 to 2026-10-26, with Hostinger at 2 cores, Oracle's copies came first.)
- **Out at once.** A copy that cannot be reached is skipped within 2 s and the request goes to the next copy (the visitor sees at most
  a short wait, not an error). Caddy also asks every copy for `/robots.txt` every 2 s: two misses take it out, two answers bring it back.
  If the Oracle machine falls silent, a watchdog on Hostinger cuts the connections still open to it after 3 missed pings
  (deploy/vps/oracle/watch.sh), so requests already sent there are sent again to Hostinger.
- **Never two releases.** A page from one build and a click answered by another do not fit together, so the release is built once (on
  Hostinger), copied to Oracle and switched over just before Hostinger (deploy/vps/deploy.sh). If anything fails on Oracle, its copies
  are stopped and Hostinger takes everyone.
- **Changes reach every copy.** A teacher's save or an admin edit on any copy tells the other seven (src/lib/edge/peers.ts), through the
  tunnel for the other machine; a copy that does not answer is told again every 10 s until it does.
- **Java runs on both.** Each machine has its own Java runner (2 programs at once, 30 waiting), so Java capacity doubled too; Python,
  C, shell and SQL run in the student's browser and need no server.
- **Only on Hostinger**: the study-music search (its daily YouTube count is a file there).

## Tested on 2026-10-25 (01:36-01:42 IST, live, a request every quarter second through Cloudflare)

| What was done to Oracle | Requests | Errors | Slowest |
|---|---|---|---|
| copy 1 stopped, then copy 2 too, then both started | 75 | 0 | 0.99 s |
| the tunnel cut (the machine gone), then restored | 168 | 1 | 5.6 s |

The one error is the request whose answer was crossing the tunnel at the instant it was cut (its headers had already gone out), which no
balancer can send again. Pages from Oracle arrive 10-45 ms later than from Hostinger (the trip through the tunnel); the same 27 pages,
compared on both machines, gave the same answers.

## Taking Oracle out (undo)

- **For a while** (keeps everything else), on Hostinger: `ssh -i /root/.ssh/quizspace_oracle_deploy root@10.66.0.2 systemctl stop
  quizspace quizspace-b`. Caddy sees it within 6 s and Hostinger takes everyone. `systemctl start` brings them back.
- **For good**: put back `/root/quizspace.caddy.bak-pre-oracle-20261025` as `/etc/caddy/quizspace.caddy`, `caddy validate`, reload;
  `/root/env.local.bak-pre-oracle-20261025` back as `/srv/quizspace/shared/.env.local` and restart both copies.

## Things to know

- **Free only within Always Free:** 2 OCPU, 12 GB, 200 GB disk. (The console's banner still quotes the old 4 OCPU / 24 GB; Oracle's
  documentation says 1,500 OCPU-hours and 9,000 GB-hours a month.) A bigger machine is billed once the trial ends (22 Nov 2026).
- **Oracle may reclaim an idle Always Free machine** (CPU, network and memory under 20% for 7 days). Taking visitors first keeps it busy;
  upgrading the account to Pay As You Go removes the rule (Always Free stays free; set a budget alert).
- **A setting changed in Hostinger's `.env.local` must be changed in Oracle's too** (same file, two tunnel lines differ).
- **The database is the next limit.** Two machines roughly double what the app can render; Supabase was measured at about 14 papers
  opened a second, and signed-in pages stay as fast as Sydney allows.
- Oracle keeps its own page cache, so it reads the database itself (a little more Supabase traffic, mostly after a deploy).
