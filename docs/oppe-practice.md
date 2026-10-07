# OPPE practice (coding questions)

Built 2026-10-05 to 2026-10-06 to give Quiz Space what the separate OPPE practice site has: programming
questions that run and are checked in the page. This is how it is put together, how it is protected, how
papers get in, and what is known to be weak. The scripts' headers say how each one is run.

## What it is

- An OPPE paper is an **ordinary paper** (`question_papers`, `question_sets`, `questions`) filed under the exam
  types `oppe-1` or `oppe-2` (migration 0051). Its questions have `type = 'programming'`. Because it is an
  ordinary paper it goes through everything an ordinary paper does: its public page and sitemap entry
  (docs/seo.md), `open_set` with its caps, pace and risk scan (docs/protection.md), the content log, the
  per-account watermark on the question text, and the explanations route.
- Five tables hold what a coding question needs on top of that (0051):

| Table | Holds | Readable with the public key? |
|---|---|---|
| `code_specs` | per question: title, language, starter code, harness, database, section, time limit | no |
| `code_tests` | per question: each test's input, a SHA-256 digest of its answer, and the answer itself for visible tests | no |
| `code_databases` | the datasets SQL and Python-with-a-database questions run against, and their schema | no |
| `code_sections` | "solve any N" rules of a paper | no |
| `code_submissions` | a student's checked code and its pass count; each student reads and adds only their own (0054 trimmed the grants to exactly that) | own rows only |

- The pages read these tables on the server (`src/lib/code/queries.ts`, `src/lib/supabase/content.ts`) and send
  the browser only what it may see: a visible test in full, a hidden test as its input and a digest of its
  expected output (or, for SQL, of the expected rows). A hidden test's expected text never exists in the page.
  A signed-out visitor gets this only for the paper's first three questions (`LEAD_IN`), as for any paper.

## Where code runs

| Language | Where | How |
|---|---|---|
| Python | the student's browser | Pyodide 0.26.4 from jsDelivr, in a Web Worker |
| Python with a database (`python-pg`) | the browser | Pyodide plus PGlite (Postgres in WebAssembly), `psycopg2` is a small bridge (`src/lib/code/pg-bridge.ts`); PGlite is pinned to 0.5.8 in `python-runner.ts` |
| SQL | the browser | PGlite 0.5.4; answers run through `runSqlAnswer` (`sql-exec.ts`), each on its own clone of the dataset |
| C | the browser | Clang compiled to WebAssembly (`@yowasp/clang`) |
| bash | the browser | just-bash, bundled at `public/runtimes/just-bash-<version>.js` (`node scripts/oppe/build-shell-runtime.mjs`) |
| Java | **our server** | `/api/code/java` hands the program to the Java runner on the VPS (below) |

Every third-party script is loaded from a **pinned version**. Never use a jsDelivr address without `@version`: it
serves whatever the newest release is, and that would then run on this site for every student.

## Marking

A coding question is marked by the share of its tests that passed on the student's last **Submit** (the run that
includes the hidden tests). Papers can have "solve any N" sections (`code_sections`); only the best N count
(`src/lib/scoring.ts`).

**Known weakness: the pass count is reported by the browser and the server believes it.** A student can send
"10 of 10 passed" to `/api/attempts` and get full marks, and those scores feed the leaderboard. It exposes no
questions. It is the same trade the OPPE practice site makes (code is checked in the browser, so the browser
says how it went). Fixing it means re-checking on the server, or keeping OPPE papers off the leaderboard.

## Protection

Everything in docs/protection.md applies, because the papers are ordinary papers. Specific to coding:

- The code tables and the questions are not readable with the public key (checked 2026-10-06: every
  request with the public key returned "permission denied").
- Solutions come through `/api/solutions/<question>`, which needs a sign-in and a paper opened (`may_read_question`).
- **Java run limit** (`code_run_limit`, migration 0053): 240 runs an hour and 1,200 a day per account, on the
  Protection page like the other limits. Staff and teachers are exempt. A Submit runs one Java run per test.
- Hidden tests ship to the browser as input plus digest. A digest cannot be turned back into the answer, but an
  answer that is short (a number) could be guessed and checked against it. Accepted; the OPPE practice site is the same.

## The Java runner (on the VPS, not in the browser)

Java is the one language that runs on our server, since a JVM does not fit in a browser tab. Source: `deploy/java-runner/`.

- It listens on `127.0.0.1:4100` only and answers only requests carrying a shared key (`JAVA_RUNNER_URL` and
  `JAVA_RUNNER_KEY` in the app's `.env.local` on the server, the same key as `RUNNER_KEY` in `/srv/java-runner/env`).
- Each program is compiled once and run per test inside **bubblewrap**: no network, a read-only system, only its
  own job folder writable, 256 MB of heap, the question's time limit (at most 15 s), 1 MB of output. Two jobs run
  at once, 30 wait, the rest are told "busy". Its own systemd slice caps it at 900 MB and 60% of one core.
- Set up on 2026-10-06: `openjdk-17-jdk-headless` and `bubblewrap` installed, user `javarun`, `/srv/java-runner`,
  service `java-runner`. A test run of the sandbox showed: no network, none of the server's files visible, memory
  and fork bombs stopped, infinite loops killed, 40 simultaneous runs answered 32 and 8 "busy" with the site unaffected.
- **Extra hardening** (all in `deploy/java-runner/`, installed by the steps in its README):
  - `java-runner-hardening.conf` (a systemd drop-in): the runner cannot see the other sites (`/srv` is hidden apart
    from its own folder), has an empty capability set, no network except its own port, blocks the system calls
    attacks use (kernel modules, raw I/O, debugging, BPF, io_uring, keyrings), and a file size limit.
    `ProtectKernelTunables`, `ProtectKernelModules`, `ProtectKernelLogs`, `ProtectControlGroups`, `ProtectClock`
    and `ProtectHostname` must stay **off**: with any of them on, bubblewrap cannot mount its own `/proc` and
    every run fails.
  - `java-runner-jobs.mount`: a 256 MB RAM disk for the job folders (20,000 files, no execute), so a program that
    writes without end fills that, not the server's disk.
  - In `server.mjs` itself: the files a program leaves behind are read only if they are plain files inside the job
    folder (the first version followed symlinks and could return any file the runner could read), and the JVM's
    metaspace, direct memory and code cache are capped.
- Restart: `systemctl restart java-runner`. Look: `journalctl -u java-runner`, `curl 127.0.0.1:4100/health` on the server.
- No Java question exists yet (all 218 are Python, SQL or Python-with-a-database), so the runner is idle until one is added.

## Getting papers in

1. `scripts/oppe/export-oppe-pyqs.mts` reads the past papers from the OPPE practice site's database into a file.
2. `scripts/oppe/import-oppe.mts` writes them here **as drafts** (`--commit`; `--only=<paper key>` for one). It leaves
   behind everything of the other site that is not content (hosts, timestamps, slugs, tags), computes SQL tests by
   running the reference query locally so the reference never reaches the browser, and keeps hidden tests as digests.
3. The code for it must be live on the site first. Then `scripts/oppe/publish-oppe.mts --commit` publishes the drafts
   and clears the cache.
4. After publishing: `npm run seo:indexnow -- --since <date>` (docs/seo.md) and resubmit `sitemap.xml` in Search Console.

A paper's exam (OPPE 1 or OPPE 2) can be changed on its admin page. A paper needs a term or a sitting date to
have a good title and address; a paper with neither is titled "Undated".

## SQL questions that change data

`runSqlAnswer` in `src/lib/code/sql-exec.ts` is the one way an answer runs, in the browser and when the importer builds
tests. An answer may hold several statements. Without a check query, the last statement that returns rows is graded,
so a plain SELECT question works as before. For a question about changing data ("write an UPDATE that ..."), put a
**check query** in the question's `harness` (for example `SELECT * FROM orders ORDER BY id`). The answer runs, then
the check query, and the check query's rows are graded. Its ORDER BY decides whether row order matters. Every run
works on its own clone of the dataset (built once as a master that never runs anything) and the clone is thrown away
after, so nothing an answer does, even a COMMIT, reaches the next run. Python-with-a-database runs work the same way.

## System Commands (bash, sed, awk)

System Commands OPPE answers run in the browser engine above, so the engine has to behave like the real tools the exam
used (GNU bash, sed and gawk). It does not out of the box, and `scripts/oppe/build-shell-runtime.mjs` patches it. Each
patch has to match the library's code exactly once, so a new just-bash version stops the build instead of losing a fix.
What is patched: `gawk` and `awk -f` (`shell-extras.mjs`); `asort`, `asorti`; number to string by CONVFMT (`%.6g`, also
for `printf "%s"`); `printf %f` rounding of exact ties to even; awk operator precedence (concatenation, then comparison,
then `~`); awk `continue` leaking out of an inner loop; `sed -E` for `/regex/` addresses; grep `\+` and `\?`;
`$(( ${x//a/b} ))` and `$(( $(cmd) ))` evaluated as expressions; `paste -d '\0'`; sed `\U \L \E \u \l`; sed ranges
whose end regex also matches the start line; `sort -k` on lines with leading blanks; `awk -v OFS=` (and ORS, OFMT,
CONVFMT, SUBSEP); `read` and `mapfile` on non-ASCII text; `cmd < emptyfile` reading the script's stdin; `find -type l`;
and `date -d` (20210115, Jan 15 2021, +2 days, ...; read in the zone it prints in, TZ or UTC).

The operating-system side is `scripts/oppe/shell-os.mjs`. Hard links are one file under two names (writes, chmod and
link counts follow), with stable inode numbers. `ls`, `stat`, `du`, `cmp`, `file` and `shasum` are rewritten to print
what GNU prints when piped (`ls -l` with real modes, link counts and `->` targets, `ls -i`, `stat -c %h %i`, `du -b`,
`file` from the content). Processes: `cmd &` gives `$!` a pid, and a background `sleep` (not run) stays a live process
that `ps` (plain, `-f`, `-ef`, `u`, `aux`, `-o`), `kill` (signals, `%job`), `pkill`, `pgrep`, `killall`, `jobs` and
`wait` see and end. A harness that needs processes starts them itself, for example `for t in "$@"; do sleep "$t" &
done`, and prints `ps -o comm=` (pids depend on how many processes an answer starts).

A sed or awk question stores a **harness** containing `{{code}}` (`CODE_MARKER` in `check.ts`): the student's code is
written to `script.sed` or `script.awk` and run as the exam runs it. Other questions need no harness.

- `scripts/oppe/import-shell.mts <folder>` checks and imports papers (drafts). It runs every reference solution in the
  same engine, compares with the output the paper gives, runs the same program in this machine's own tools and reports
  differences, and refuses a starter that already passes. `--skip-failing` leaves out questions whose solution does not
  reproduce its own tests (the older papers' own solutions are not all right). Differences from this machine's tools
  are expected on Windows (no symlinks or chmod, case-insensitive names, its own `ps`). Papers can be `.txt` (see the
  header of the script) or `.json`.
- Quizzes and end terms known only by their term come from the official answer-key PDFs through `scripts/answer-keys`
  (`convert.py`, `sheets.py`, `upload-sheets.mjs`, with a placeholder date) and `scripts/oppe/import-term-papers.mts`,
  which then replaces the placeholder with the term.

## Where to look

| What | Where |
|---|---|
| Coding screen | `src/components/code/CodeQuestion.tsx`, `CodeEditor.tsx`, `SchemaDiagram.tsx` |
| Runners | `src/lib/code/` (`python-runner.ts`, `sql-runner.ts`, `c-runner.ts`, `shell-runner.ts`, `java-runner.ts`, `worker-runner.ts`) |
| Checking and digests | `src/lib/code/check.ts`, `grading.ts` |
| What the page is given | `src/lib/code/queries.ts`, `src/app/practice/[setId]/page.tsx` |
| Java route and its limit | `src/app/api/code/java/route.ts`, `noteCodeRun` in `src/lib/access.ts` |
| Tables | migrations 0051 (tables, exam types), 0053 (Java run limit), 0054 (grants) |
