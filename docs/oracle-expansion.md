# Quiz Space on two machines: Oracle first, Hostinger after

**Goal (owner, 2026-10-25):** more room for students, at no cost. Visitors go to the Oracle machine first; when it is full, the rest go
to Hostinger; if anything is wrong with Oracle, Hostinger takes everyone at once. Supabase (the database) and Jitsi stay where they
are. The machine itself and its setup: deploy/vps/oracle/README.md.

## How a visit travels

```
student → Cloudflare → Hostinger: Caddy ─┬─ Oracle copy 1 (10.66.0.2:3100) ┐ first, through the private tunnel
                                         ├─ Oracle copy 2 (10.66.0.2:3101) ┘
                                         ├─ Hostinger A (127.0.0.1:3100)   ┐ when Oracle is full or out
                                         └─ Hostinger B (127.0.0.1:3101)   ┘
```

- **One way in.** Everything still enters through Hostinger's Caddy, so the origin lock, the scraper trap, fail2ban, the logs and the
  old address's redirects work exactly as before. Hostinger and Oracle are both in Mumbai, 3 ms apart through the tunnel.
- **Oracle first.** Caddy takes the first copy in the list that is up and not full. A copy with 12 requests in hand is full; the next
  one takes the request. The copies on Hostinger take what Oracle cannot, which keeps Hostinger free for the other site and Jitsi.
- **Out at once.** A copy that cannot be reached is skipped within 2 s and the request goes to the next copy (the visitor sees at most
  a short wait, not an error). Caddy also asks every copy for `/robots.txt` every 3 s: two misses take it out, two answers bring it back.
- **Never two releases.** A page from one build and a click answered by another do not fit together, so the release is built once (on
  Hostinger), copied to Oracle and switched over just before Hostinger (deploy/vps/deploy.sh). If anything fails on Oracle, its copies
  are stopped and Hostinger takes everyone.
- **Changes reach every copy.** A teacher's save or an admin edit on any copy tells the other three (src/lib/edge/peers.ts), through the
  tunnel for the other machine; a copy that does not answer is told again every 10 s until it does.
- **Only on Hostinger**: the study-music search (its daily YouTube count is a file there) and the Java runner (the Oracle copies use it
  through the tunnel).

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
