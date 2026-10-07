# Cloudflare page cache for Quiz Space

**Status (2026-10-08): LIVE, stage 2.** The Caddy policy is on the server, instant updates are on (the app clears Cloudflare itself after every public
change; a deploy does too), and Cloudflare holds the 4 cache rules of stage 2. Everything was checked on the live site (cache behaviour for every kind of
address, real browsers, two separate visitors, instant updates for three kinds of change). Roll back one step with
`npx tsx scripts/cloudflare/apply.mts --stage=1 --apply`, or remove everything with `--remove --apply`.

Known behaviour, observed live (nothing here is a fault, but know it):
- Cloudflare keeps copies **per location**, so the first visitor in each city gets the server's answer and later ones in that city get the copy.
- Once the link-click data of an address is kept, a *plain* request to that exact `?_rsc=<hash>` address is handed that data by Cloudflare instead of the
  Caddy redirect (the request never reaches Caddy). It cannot replace what is kept (tested attacker-first on four fresh addresses), but a crawler that asks for
  such an address when it is warm sees data instead of being redirected to the clean page. Rare, and those addresses are not the real pages.
- The app copies' memory grew from about 300 to about 610 MB over the first hours of heavy testing; watch it (act above 2 GB).
- The old Cloudflare purge token on the server is the broad `CLOUDFLARE_API_TOKEN`; swap it for a purge-only token and revoke the broad one.
- The one Cloudflare rate-limit rule was raised from 400 to 1000 requests per 10 s (a flood guard, not the scraper defence).

Cloudflare already sits in front of the site (proxy, rate limit, bot filter, origin lock, fail2ban bans) but keeps **no page**
today: every page request, public or not, reaches the VPS. This adds a careful page cache.

## What to expect (honest)

Replaying the real access log (57 hours, 60,000 requests) against a cache that obeys the TTLs the pages send:

| | share of server work absorbed |
|---|---|
| public pages only (stage 1) | about 2% |
| plus Next.js navigation payloads (stage 2) | about 5% |

That is small **today** because traffic is a thin long tail (about one request a minute): the same page rarely repeats within its
15 minutes to a day. It grows with traffic, and it also gives the site a shock absorber for a rush (a mock-test day, a promotion),
fewer requests to Mumbai-to-VPS for students far from it, and a cached copy if the server restarts. It does **not** touch the biggest
costs, which are (measured in the same log): first-time renders of paper pages by crawlers (26% of server time), staff admin pages
(11%) and `/api/me` on every page load (8%). Those need app changes, not a cache.

So: worth having before you promote the site; not urgent, and not a speed-up you will notice this week.

## Three things that make caching this site dangerous, and what stops each

1. **Navigation requests share an address with the page.** Next.js asks for a page's data at the page's own address plus
   `?_rsc=<hash>` and an `RSC: 1` header. Cloudflare ignores the `Vary` header, so a plain request carrying a copied hash would be
   stored under the key real navigation uses, and every link click on that page would then get a whole page instead of data (Next
   falls back to a full reload) until it expired. It is not an attack that triggers this but an ordinary crawler: in the last 57 hours
   11,312 requests from **OpenAI's search crawler** (42 addresses, 718 pages, 388 different hashes) fetched such addresses as pages, each
   answered with the full 270 KB page; for about 170 of those pages that was the only address it had found. Stopped by (a) Caddy
   **redirecting** such a request (hash, no header) with a permanent 308 to the same address without the parameter, `no-store`: the
   crawler follows it and reads the real page, byte-identical to the normal one, so no crawler is ever turned away and every page stays
   rankable (tested for OpenAI, Google, Bing and an AI assistant on seven pages), and (b) the rules never storing anything with `rsc`
   in the query in stages 0 and 1. The tests run the mix-up and show it works without the guard (`control:` in `npm run edge:verify`).
2. **"Not found" pages carry the same `s-maxage` as real pages** (1 to 24 hours). A cache that kept one would go on saying "not
   found" after the paper was published. Stopped by Caddy marking every 4xx/5xx `no-store`.
3. **A deploy changes the file names inside pages.** A page kept before a deploy names script files the new release no longer
   serves. Stopped by (a) `deploy/vps/static-pool.sh`, which keeps the script files of every recent release for Caddy to serve
   (30 days), and (b) deploy.sh clearing Cloudflare's copies after each deploy when a purge token is available.

Also: `/privacy`, `/terms` and `/refunds` are left out on purpose (built once, sent with `s-maxage` of a year).

## How the rules work

`src/lib/edge/cache-rules.ts` is the single source. One principle: **Cloudflare keeps a response only when the page's own
`Cache-Control` says it may** (`s-maxage` or positive `max-age`; not `private`, `no-store`, `no-cache`; no `Set-Cookie`). The
rules only decide which addresses may be *asked*; the page answers. Next.js marks pages that read a visitor's session
`private, no-store`, so a page that starts depending on the visitor can never be kept by mistake. The tests also run the rules in
front of a server that wrongly marks everything public: private areas are still never kept.

Cloudflare applies every matching rule and the **last** one wins per setting, so the "never" rule is last.

| stage | what is kept | file |
|---|---|---|
| 0 | `/about` only: a canary to prove an HTML page is kept on your plan | `rules/stage0.json` |
| 1 | public pages (`/`, `/about`, `/pyq/…`, `/exam/…`, `/program/…`, `/year/…`), sitemaps, `llms*.txt`, the song search; never: `/api/*` (except the song search), `/admin`, `/teach`, `/dashboard`, `/mistakes`, `/result`, `/practice`, `/paper*`, `/search`, `/auth`, `/login`, `/all-questions` (the trap), `/csp-report`, `/course`, `/browse`, `/subjects`, and anything with `rsc` in its query | `rules/stage1.json` |
| 2 | also the navigation payloads (exact `?_rsc=`) of the public page families. **Needs the Caddy guard on the server first.** | `rules/stage2.json` |

Static files (`/_next/static/*`, `/art`, `/promo`, icons, `robots.txt`) are deliberately not touched: Cloudflare already caches
them by file type. So is `/_next/image`: its answer depends on the browser (WebP for one, PNG for another, `Vary: Accept`) and Cloudflare ignores `Vary`,
so whoever asked first would decide the format for everybody; it is also absent from the access log, so the gain is unknown. Every rule is limited to `quizspace.unknowniitians.com`, so the rest of the zone is untouched.

Sizes: 1 / 3 / 4 rules of the 10 the Free plan allows. Expressions use only fields and functions every plan has.

## Rollout, in this order (each step can be undone)

**A. Caddy policy to the server** (`deploy/vps/quizspace.caddy`: the `_rsc` redirect, errors `no-store`, the static pool).
This changes how the site is served even before any Cloudflare rule exists (it also turns the crawler's `?_rsc=` requests into one cheap
redirect instead of a full page each, and serves script files straight from disk), so do it on its own and watch for a day.
```
scp -i ~/.ssh/quizspace_vps deploy/vps/quizspace.caddy root@62.72.29.5:/etc/caddy/quizspace.caddy.new
ssh -i ~/.ssh/quizspace_vps root@62.72.29.5 'set -e
  cp /etc/caddy/quizspace.caddy /root/quizspace.caddy.bak-pre-edge
  cp /etc/caddy/quizspace.caddy.new /etc/caddy/quizspace.caddy
  if ! caddy validate --config /etc/caddy/Caddyfile; then cp /root/quizspace.caddy.bak-pre-edge /etc/caddy/quizspace.caddy; echo "does not validate: old file put back"; exit 1; fi
  systemctl reload caddy'
```
A file that does not validate is put back before anything reloads. Then deploy once (`deploy/vps/deploy.sh`) so `static-pool.sh` fills
`/srv/quizspace-static-pool` (beside `/srv/quizspace`, not inside it: that folder is private to the app's user and Caddy runs as another);
until it has run the pool is simply empty and Caddy hands every file to the app as before. Check it works: pick a script name from the page
source and `curl -sI https://quizspace.unknowniitians.com/_next/static/chunks/<name>.js` answers `cache-control: public, max-age=31536000, immutable`
(from the pool or from the app, both say that), and `ls /srv/quizspace-static-pool/_next/static/chunks | head` on the server shows files.
Undo: copy the backup back and reload.

**B. Two tokens** (Cloudflare dashboard, My Profile, API Tokens, zone `unknowniitians.com` only; put them in `.env.local`, never in git):
- `CLOUDFLARE_CACHE_TOKEN`: Zone > Cache Rules > Edit (if the API asks, also Account > Account Rulesets > Edit)
- `CLOUDFLARE_PURGE_TOKEN`: Zone > Cache Purge > Purge

**C. Stage 0, the canary.**
```
npx tsx scripts/cloudflare/apply.mts --stage=0            # dry run: reads the zone, changes nothing
npx tsx scripts/cloudflare/apply.mts --stage=0 --apply
curl -s -o /dev/null -D - -A "Mozilla/5.0" https://quizspace.unknowniitians.com/about | grep -i -E "cf-cache-status|age"    # twice: MISS, then HIT
```
**If the canary never hits:** one report found Free-plan Cache Rules refusing to keep HTML (`cf-cache-status: DYNAMIC` every time) while a
Page Rule "Cache Everything" worked. Cloudflare's documentation says Cache Rules do keep HTML; that report is a single case and its
cause was not identified, so test it here, not assume. If it really never hits: remove the rule (`--remove --apply`), and stop; do **not**
reach for "Cache Everything" with a fixed lifetime, which ignores the page's `private` and would store personal pages. Stage 1 would still
help for images, the song search and the sitemaps, but not for pages.

**D. Stage 1.** `apply.mts --stage=1 --apply`. Before changing anything it checks the live site has the Caddy policy and refuses otherwise.
Watch for a day: pages look right signed in and signed out; `cf-cache-status: HIT` on `/`, `/exam/end-term`, `/pyq/…`; nothing
under `/papers`, `/subjects`, `/practice`, `/api/me` ever HIT; the Caddy access log lines per minute fall.

**E. Stage 2 (optional).** Only after stage 1 has run cleanly for a day or two. Adds the navigation payloads (82% of requests on public
pages). `apply.mts --stage=2 --apply` also checks the guard is live.

**Rollback at any point:** `npx tsx scripts/cloudflare/apply.mts --remove --apply` removes only our rules (the zone's earlier rules were saved to
`deploy/cloudflare/backups/` and are never deleted by this tool unless you let it). Then `purge.mts --prefix=/ --apply`.

## Freshness: changes reach everyone at the same moment

Built so that nothing has to be remembered by hand. Whenever public content changes, in this order and within about a tenth of a second:

1. **The shared signal is written** (`src/lib/content-version.ts`): both app copies drop what they hold in memory for a minute (the taxonomy, the paper
   list). Before this, `refresh()` could clear only the copy that handled the request.
2. **Both app copies expire their page caches.** The copy that handled the change does it, then tells the other over the local network
   (`src/lib/edge/peers.ts`, through the secret-protected `/api/revalidate`) and waits for its answer. This is needed because Next.js expires its
   page cache only in the process that was told (its own docs say so: `how-revalidation-works.md`). The test caught exactly this: copy B went on serving
   the old page.
3. **Cloudflare's copies are cleared** (`src/lib/edge/purge.ts`), last, so Cloudflare can never fetch an old page from a copy that had not heard.

What triggers it: everything that goes through `refresh()`: a teacher saving, approving or deleting a solution or a video; staff editing a paper, question,
option, subject, exam type, programme, announcement or exam date; publishing or removing a paper; a script import (`npm run cache:refresh`). A student's own
submission (`user:<id>`) never purges anything: that would empty the cache for everybody all day. **A deploy** clears Cloudflare after the new release
answers (`deploy/vps/purge-edge.sh`, run on the server with its own token; this machine's token if the server has none).

Bursts (ten solutions saved together, an import) are gathered: the first change purges at once, the rest go together as soon as 20 seconds have passed since,
so Cloudflare's Free-plan limit (5 purge calls a minute) is respected, a failed purge is retried (after 0.7, 1.5, then 45 s...), and nothing is dropped.
Saving never waits for Cloudflare and never fails because of it.

**To switch it on, add to `/srv/quizspace/shared/.env.local` on the server** (REVALIDATE_SECRET is already there), then deploy or restart both copies:
```
CLOUDFLARE_PURGE_TOKEN=<token with only Zone > Cache Purge > Purge on unknowniitians.com>
APP_PEER_URLS=http://127.0.0.1:3100,http://127.0.0.1:3101
```
Without them nothing changes from today: the app simply does not purge or relay. The same token as `CLOUDFLARE_PURGE_TOKEN` in your own `.env.local` serves the manual tool.

**What "at the same moment" cannot cover** (small, and they were there before):
- A browser that already opened the page keeps its own copy for a short time: the app's router keeps a visited page for 30 seconds (`staleTimes` in
  `next.config.ts`), and a student's solution answers (`/api/solutions`) may be kept by their browser for 60 seconds. A reload always shows the new one.
- Private pages are never kept, so a student or teacher signed in always sees the latest.

Manual purge, any time: `npx tsx scripts/cloudflare/purge.mts --prefix=/pyq/java,/exam --apply` or `--prefix=/ --apply` for the whole host.

## Testing it yourself

```
npx next build && npx next start -p 3999                      # a production build, one terminal
CADDY_BIN=/path/to/caddy npm run edge:verify                  # another: about 280 checks (rules, Caddy, attacks, apply/purge tools) (a Caddy 2.11.x binary; the server runs 2.11.6)
npm test                                                      # includes the rule, scheduler, relay and purge tests
# and the full change-to-everyone chain with two app copies (needs a built copy of the site, e.g. a git worktree):
CADDY_BIN=/path/to/caddy npx tsx scripts/cloudflare/verify-purge.mts --app-dir=/tmp/qsbuild
```
`edge:verify` starts the real production Caddy file on a local port, puts a model of Cloudflare's cache in front (`edge-sim.mts`, built from
Cloudflare's documentation) and attacks it: the `_rsc` mix-up in every spelling, odd paths (`/pyq/../admin`, `/ADMIN`, `//admin`), a server that
lies that everything is public, errors, cookies, expiry and stale-while-revalidate, a burst of 30 visitors, then inspects everything the cache
held. It also runs `apply` and `purge` against a pretend Cloudflare API. `browser-check.mjs` (needs `playwright-core` and a Chromium) does the
same with a real browser: two separate visitors, link clicks stay client-side, nothing legitimate refused, no console errors.

## What could not be verified without your Cloudflare account

- Whether the Free plan keeps an HTML page at all, and honours an `s-maxage` below the plan's two-hour minimum for **overridden** lifetimes (these
  rules never override; they follow the page). That is what stage 0 finds out.
- Whether Cache Rules on the Free plan can see request headers (the rules avoid needing to) and whether prefix purge accepts the bare host
  (`purge.mts --prefix=/`; deploy.sh falls back to purging everything).
- The simulator is a model from the documentation, not Cloudflare. The real thing is confirmed by `cf-cache-status` after stage 0 and 1.

## Files

| file | what |
|---|---|
| `src/lib/edge/cache-rules.ts` | the rules, their Cloudflare form and a local model of them |
| `src/lib/edge/plan.ts` | what to send, kept apart from sending it; protects rules somebody else made |
| `deploy/vps/quizspace.caddy` | the origin side: `_rsc` redirect, errors `no-store`, static pool |
| `deploy/vps/static-pool.sh`, `deploy.sh` | the pool, and the purge after a deploy |
| `scripts/cloudflare/apply.mts`, `purge.mts`, `api.mts` | the only code that talks to Cloudflare (dry run unless `--apply`) |
| `src/lib/edge/purge.ts`, `purge-scheduler.ts`, `peers.ts`, `tags.ts`, `src/lib/content-version.ts`, `memoise.ts` | instant updates: purge, gathering, relay, shared signal |
| `scripts/cloudflare/edge-sim.mts`, `caddy-local.mts`, `stack.mts`, `verify.mts`, `verify-purge.mts`, `browser-check.mjs` | local testing |
| `deploy/vps/purge-edge.sh` | the purge a deploy runs on the server |
| `deploy/cloudflare/rules/stage{0,1,2}.json` | exactly what each stage sends (`npm run edge:rules`) |
