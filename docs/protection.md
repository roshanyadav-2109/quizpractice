# Copy protection (scraper defence)

Built 2026-10-01/02 after five linked accounts opened 466 papers (11,547 questions) in a day.
Switchboard: **/admin/protection** (admins only). Migrations 0042 to 0044; code in `src/lib/access.ts`,
`src/lib/protection.ts`, `src/app/admin/protection/`.

## Rules and their starting mode

| Rule | What it does | Mode |
|---|---|---|
| caps | 100 new papers a day, 30 an hour, per account | enforce |
| pace | wait 8 s / 20 s / 45 s between new papers after the first 10 of the day | **watch** |
| search_limit | 60 searches an hour, 300 a day | enforce |
| code_run_limit | 240 Java runs an hour, 1,200 a day, per account (migration 0053; Java runs on the server, so each costs a JVM) | enforce |
| machine_pace, no_use, subject_spread | signals scored after every paper opened (gaps use each paper's first opening; "use" = an attempt, an explanation read or a reading receipt, because learning mode makes no attempts) | enforce |
| bot_agent | browser name sent with paper-opening requests (never the sign-in session: the site's own server finishes some sign-ins as "node") | **watch** |
| no_receipts | papers opened but never read (page leaves a receipt) | **watch** |
| auto_ban | ban on a combination of the signals | enforce |
| linked | ban an account on the same browser and address as a banned one | **watch** |
| device_block | block the banned account's browser id (d:) for good; signing in on it only flags, it bans only with another signal | enforce |
| ip_block | block its addresses for 24 hours, restarting when seen again; sign-in and paper opens only | enforce |
| lockdown | manual: caps drop to 10 a day and 5 an hour for everyone | off |

`off` does nothing, `watch` logs "would have ..." and changes nothing, `enforce` acts.

## Undoing
- A ban: Admin > Protection > Blocked & banned > Undo ban (releases the account, its browser and its addresses).
- A rule: Rules > Undo its bans (every ban that rule made) and set it to Off or Watch.
- An address or browser: Release. Every decision is a row in `risk_events`.

## Notes
- Only the browser's own random id (`d:`) is blocked. The trait hash (`f:`) is shared by students with the same
  phone, so it only links accounts.
- Reading receipts only count once pages have started sending them.
- The Vercel plan allows 3 firewall rules (trap, two rate limits) plus IP entries; bot agents are caught in the app.
- The device beacon collects screen, time zone, graphics and language traits: state it in the Privacy Policy.
- The `no e-mail` rule: nothing in this system sends mail. Alerts are the Live events tab.

## Accuracy rules (after the 2 Oct audit)
- A session whose browser is "node" is the site's own server completing a Google sign-in (15 students had one).
  It is not evidence of a script. Blocked addresses come only from visitors' own requests.
- Learning mode creates no attempts (0 of 73), so "no attempts" never means "no use".
- One paper recorded twice milliseconds apart (an old race) is counted once; open_set now serialises per account.
- Admins can mark an account Trusted (never auto-banned): account page > Trust this account.
- Speed: opening a paper costs about 0.6 ms in the database; the minute scan about 0.5 s on 28x today's volume.

## PDF downloads are not scraping (2026-11-10, migration 0078)
- A PDF download counts as opening the paper, so caps and pace apply to PDFs as before. The ban signals (machine_pace,
  no_use, subject_spread, no_receipts) and their replay count only papers opened on the site (view
  `risk_site_opens`: an opening followed within 5 minutes by a PDF download of that paper is left out).
- Why: a student downloading the papers of their exam (25-30 about 10 s apart, then studying offline) looked exactly
  like a scraper. From 5 to 9 Nov all 25 flagged accounts were PDF downloaders; bans 35 (6 Nov) and 71 (9 Nov) were
  students and were undone the same night, with ban 71's 20 addresses.
- Trade-off the owner accepted: an account taking only PDFs is never banned automatically. Its guards are sign-in,
  30 PDFs a day (`src/app/api/pdf/[setId]/route.ts`), pace, caps and the "Downloaded by" stamp; Admin > PDF downloads
  shows who took what, for a manual ban. Undo: 0078's header.
