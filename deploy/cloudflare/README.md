# Cloudflare page cache for Quiz Space

**Status: built and tested on a laptop; nothing is applied to Cloudflare or to the server.** Everything here is files, scripts and
tests. Your Cloudflare account was never contacted while this was made (the tools were run against a pretend API).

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

## Freshness and purging

A kept page does not hear about a new paper or a corrected question until its lifetime ends (set by the page): `/` and `/program/…` 1 hour,
subject and exam pages and `/year/…` 15 minutes, paper pages 1 hour to a day, `/about` a day, sitemaps 6 hours. After publishing something you
want live at once:
```
npx tsx scripts/cloudflare/purge.mts --prefix=/pyq/java,/exam --apply
npx tsx scripts/cloudflare/purge.mts --prefix=/ --apply          # this host, everything
```
Free plan: 5 purge calls a minute, 100 items per call. Every deploy purges by itself when `CLOUDFLARE_PURGE_TOKEN` is set.

## Testing it yourself

```
npx next build && npx next start -p 3999                      # a production build, one terminal
CADDY_BIN=/path/to/caddy npm run edge:verify                  # another: about 250 checks (a Caddy 2.11.x binary; the server runs 2.11.6)
npm test                                                      # includes the rule tests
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
| `scripts/cloudflare/edge-sim.mts`, `caddy-local.mts`, `stack.mts`, `verify.mts`, `browser-check.mjs` | local testing |
| `deploy/cloudflare/rules/stage{0,1,2}.json` | exactly what each stage sends (`npm run edge:rules`) |
