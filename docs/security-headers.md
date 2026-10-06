# Security headers and the Content-Security-Policy

The browser-side headers Caddy adds to every response from `quizspace.unknowniitians.com`
(`deploy/vps/quizspace.caddy`, the `header` block). The first three are enforced; the Content-Security-Policy
is **report-only** for now.

| Header | Value | Mode |
|---|---|---|
| `Strict-Transport-Security` | `max-age=31536000` (this host only, no preload) | enforced |
| `X-Content-Type-Options` | `nosniff` | enforced |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | enforced |
| `Content-Security-Policy-Report-Only` | the allow-list below | **report only** |

## What the policy is for

A Content-Security-Policy tells the browser where scripts, images, frames and connections may come from, so a
script that should not be there (a tampered package on a CDN, a page that printed someone's text without cleaning
it) cannot run or send data out. The coding practice loads WebAssembly runtimes from jsDelivr, so this site now
runs third-party code in its pages; the policy is what limits that.

Report-only means the browser **blocks nothing**; it sends a report for each thing the policy would have blocked.
That is how the lists are corrected before they are enforced, so a missing entry cannot break sign-in or the editor.

## The reports

Browsers post them to `/csp-report` (`src/app/csp-report/route.ts`). The route keeps one log line per report
(directive, blocked address, the page's path, the source file; no query strings), at most 300 a minute per app
copy, and sits outside `/api/` so the fail2ban api jail does not count a student's browser for a burst of reports.

```sh
# on the server: the kinds of thing it would block, most common first
journalctl -u quizspace -u quizspace-b --since "1 day ago" | grep -o 'csp-report |.*' \
  | sed 's/ | page=.*//' | sort | uniq -c | sort -rn | head -30
```

## Turning it on

1. Run in report-only for at least a few days that include a busy day, and exercise the pages that load other
   things: sign-in, a paper with a YouTube video, a Python, SQL, C, bash and Java question, a Postgres-backed one.
2. For each line in the summary above: if it is something the site needs, add its host to the right directive in
   the Caddy file; if it is not, leave it blocked (that is the policy doing its job). Look at the `source=` of
   anything unfamiliar before allowing it.
3. When a day of real traffic gives no lines that matter, rename `Content-Security-Policy-Report-Only` to
   `Content-Security-Policy` in the Caddy file, then `caddy validate` and `systemctl reload caddy`.
4. Keep `/csp-report` working afterwards: with the enforced header the same `report-uri` reports real blocks.

The server copy is `/etc/caddy/quizspace.caddy`; change both it and the repository copy, `caddy validate --config
/etc/caddy/Caddyfile`, then `systemctl reload caddy` (a failed reload keeps the old config).

## Lists chosen at the start (and why)

- `script-src` allows `'unsafe-inline'` because Next.js and the Google Analytics snippet put small inline scripts in
  every page; tightening that needs per-request nonces and is a later step. `'wasm-unsafe-eval'` lets the in-browser
  runtimes compile WebAssembly; if Pyodide also needs `'unsafe-eval'`, the reports will say so.
- `connect-src` allows any `*.supabase.co` (not one project) so the database move to another region does not need
  a header change.
- Not listed, so reported if used: Cashfree (payments are not on the public pages yet), Google Fonts (fonts are
  self-hosted by `next/font`), anything else.
