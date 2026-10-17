# Moving Quiz Space to quizspacee.com

**Goal (owner, 2026-10-17):** move the site permanently from `quizspace.unknowniitians.com` to `quizspacee.com` with no loss:
no data, no links, no Google standing that a move can keep, no signed-in session, nothing a student kept in the browser, no downtime.

**Status (2026-10-17 ~17:45 IST): MOVED.** quizspacee.com is the main address (release 79ba8b3); the old address 301s every page,
hands returning browsers over, and still serves the 30-day paths. Done: steps 1, 2, 3 (tested live instead of on a third copy, see
below), 4b, 4d, 5.1–5.2, IndexNow. **Still the owner's:** 4a (Google sign-in origins: until then "Sign in with Google" fails on the
new domain), 4c (Cashfree), 4e (Search Console property + Change of Address, Bing Site Move, GA4).

Changed from the plan: the app's own host redirect (next.config.ts) was removed, because during the switch a copy built for one
address bounced visitors back to the other; Caddy alone decides the address now. With that gone the third copy was not needed:
Caddy first served the new domain beside the old one (certificates issued while the records were DNS only), then the release built
for the new address went out, then the final Caddy file.

## What "no loss" means here, and how each part is kept

| What | How it is kept |
|---|---|
| Accounts, attempts, payments, everything in the database | Nothing moves: the same server and the same database answer on the new domain. |
| Every old link (Google, bookmarks, WhatsApp, YouTube descriptions, the main site) | The old address answers every page with a **301** to the same path on quizspacee.com, for good (never switched off). |
| Google standing | 301 on every page + Search Console **Change of Address** + new sitemap + canonical tags on the new domain. Rankings wobble for some weeks after any move; nobody can promise none. |
| Being signed in | **Handover**: the first visit of a browser that has been on the old address goes through a one-time page on the old address that passes its session to the new one. |
| What a student kept in the browser (in-progress paper drafts `qp:attempt:*`, `qp:learning:*`, `qp:review:*`, `qp:mistakes`, whiteboards `qp-board:*`, recent searches, theme, music, video speed, device id `qs_did`, staff's pending YouTube uploads) | Browsers keep these per address. The same handover copies them to the new address. |
| Tabs left open across the switch (a paper being written) | The old address keeps answering `/api/*` and the site's own files for 30 days, so an open tab still saves. |
| Downtime | None: the new domain is tested on a third, temporary copy of the site first; the switch is a Caddy reload plus the usual rolling restart. |

## The handover (the only new code with risk in it)

1. A request to the old address **from a browser that carries the `qs_did` cookie and not `qs_moved`** (a returning visitor) is answered by
   `/move/export` on the old address instead of the 301. Everything else (crawlers carry no cookies, first-time visitors) gets the plain 301.
2. That page reads the browser's saved Quiz Space keys and, on the server side, the visitor's sign-in (refresh token). It sets `qs_moved=1`
   on the old address and posts both, in a top-level form POST over HTTPS, to the fixed address `https://quizspacee.com/move/import`
   (never to an address taken from the request), with the path the visitor asked for.
3. `/move/import` accepts the POST only when its `Origin` is the old address; it signs the visitor in with the refresh token (Supabase
   rotates it, so the old one stops working), writes the keys into the new address's storage without overwriting anything already
   there, and goes on to the path (only a path starting with one `/`).
4. Both pages are `no-store` and never cached by Cloudflare. A failed handover still lands the visitor on the right page, signed out at worst.

## Steps

### 1. Domain into Cloudflare (DONE 2026-10-17 16:40 IST)
- Zone `quizspacee.com` (id `464088c30e7b7cea874026b38bb34106`, Free) in "Unknowniitians@gmail.com's Account" (same account as
  unknowniitians.com, so fail2ban's account-level bans cover it too). Nameservers kay/ridge.ns.cloudflare.com set at Hostinger by API.
- Settings copied from the old zone: SSL Full (strict), min TLS 1.2, Always HTTPS, Bot Fight Mode.
- DNS: `A quizspacee.com 62.72.29.5` and `CNAME www → quizspacee.com`, **DNS only for now** (Caddy gets its certificate; the proxy is
  turned on right after). `TXT v=spf1 -all` and `_dmarc p=reject` (no mail is sent from this domain).
- Backups: `~/Downloads/hostinger-dns-quizspacee.com-20261017-before-cloudflare.json` (Hostinger's parking records).

### 2. Code (a branch, then main)
- `/move/export` and `/move/import` (above); the app's own host redirect (`next.config.ts`) leaves `/move/` alone.
- Migration: discussion link check (0060) also allows quizspacee.com.
- `src/lib/edge/cache-rules.ts` HOST, `purge.ts`, `scripts/cloudflare/*`: new host and zone; tests updated.
- `deploy/vps/deploy.sh`, `purge-edge.sh`: probe and purge the new host.
- `deploy/vps/quizspace.caddy`: a `quizspacee.com` block (the current block, new host); `www.quizspacee.com` → 301 to the bare domain;
  the old block keeps its origin lock, logging and `/api/*` + own files for 30 days, sends returning browsers to `/move/export`, and
  301s everything else (`no-store`).
- fail2ban filters match both hosts. `scripts/indexnow.mjs` default host.

### 3. Test on a temporary third copy (no effect on the live site)
- Build the release with `NEXT_PUBLIC_SITE_URL=https://quizspacee.com`, run it on port 3102 in `quizspace.slice`, serve quizspacee.com
  from it. Check: pages, canonical and sitemap, sign-in (Google needs step 4a), a paper, payments page, music, discussion links, the
  copy protection, the trap, the handover end to end with a test browser.

### 4. Outside the code
- a. **Google Cloud (owner):** add `https://quizspacee.com` and `https://www.quizspacee.com` to the sign-in OAuth client's Authorized
  JavaScript origins; add `https://quizspacee.com/api/youtube/callback` to the YouTube client's redirect URIs.
- b. **Supabase Auth:** Site URL → new domain; redirect URLs: both domains.
- c. **Cashfree (owner, production):** whitelist quizspacee.com in the merchant dashboard; webhook URL to the new domain.
- d. **Cloudflare:** cache rules + flood rule on the new zone; purge token for the new zone on the server; old zone: purge everything
  and take its Quiz Space cache rules off at the switch.
- e. **Search Console (owner's Google account):** add the property `quizspacee.com` (DNS verification: give me the TXT value and I add
  it), then at the switch: Change of Address from the old property, submit the new sitemap. **Bing Webmaster:** Site Move. **GA4:** stream URL.

### 5. The switch (night, outside class hours)
1. Purge the old zone; rolling deploy of the tested release to copies A and B; Caddy reload with the new blocks; stop the third copy.
2. Check: old home → handover / 301, new domain 200, signed-in handover with a real browser, fail2ban sees requests, Cloudflare purge works.
3. Change of Address in Search Console; new sitemap to Google and Bing; IndexNow ping.
4. Watch daily for 2–3 weeks: both domains' 4xx/5xx, Search Console coverage of both, sign-in counts.

### Undo
- Before step 5: delete the zone's DNS records; nothing else is live.
- After step 5: `deploy/vps/deploy.sh rollback` to the previous release + restore `/etc/caddy/quizspace.caddy` from its backup and
  reload. Sessions handed over stay valid on the new domain only, so after an undo those visitors sign in once more on the old one.

## Things to know
- `NEXT_PUBLIC_*` values are built into a release: a rollback to a release built before the move brings the old canonical back.
- Remove the `/api` and own-files exception on the old address after 30 days; keep the 301 itself for good.
- Revoke the Hostinger token saved as `HOSTINGER_DOMAIN_TOKEN` in `.env.local` when the move is done.
