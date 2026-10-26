# How many students Quiz Space can take

Measured on the live site on 2026-10-26 with test students only (method and tools: `deploy/loadtest/README.md`). The hardest
real moment is a mock test that everyone starts in the same minute and finishes together. The test acts that out: each student
opens the site, checks who they are, opens the dashboard, opens the paper, answers, submits, opens the result.

## The answer

| | Before the fixes (17:30 IST) | After the fixes (19:05 IST) |
|---|---|---|
| **Students starting in the same minute** | **300** (600 broke: 12% of requests over 30 s, 90 papers not opened) | **600** (1 request in 3,599 failed; 1,000 broke: 6.4% over 30 s) |
| Dashboard with 300 arriving, typical / slowest 5% | 1.5 s / 6.0 s | 0.24 s / 0.9 s |
| Opening the paper with 300 arriving | 0.9 s / 3.0 s | 0.5 s / 1.2 s |
| Dashboard with 600 arriving | 7.4 s / over 30 s | 2.1 s / 4.3 s |
| Opening the paper with 600 arriving | 3.5 s / over 30 s | 1.0 s / 2.6 s |
| Submits in the same minute | 600 fine | 600 fine |

On a normal day students arrive at different times and spend 15-60 minutes on a paper, during which they cost the server almost
nothing. With 30-minute papers and starts kept to a third of what one minute can take (about 200 a minute), that is **about
4,000-6,000 students online at once**. This is worked out from the measurements, not tested directly.

## Where the load goes

Caddy (on Hostinger) sends each request to Oracle's two site copies first and to Hostinger's two only when Oracle's are busy (12
requests in progress each).

- 300 arriving in a minute: Oracle took nearly all of it, at 71% CPU; Hostinger's copies barely moved.
- 600: Oracle at 100% CPU (the site copies about 100%, the database about 60%); within 15 s Hostinger's copies were taking
  the rest, and Hostinger reached 90-96% CPU. All four copies were full for most of the minute.
- 1,000: both machines at 100% for the whole minute; requests waited in Caddy past 30 s.

The limit is now **building pages, on both machines' CPUs**, not the database. Going higher means more CPU (the bigger VPS) or
lighter pages (opening a paper is now the costliest step: about 110 ms of server time each).

## What changed (2026-10-26)

Measured cost of one dashboard before: 360 ms of server time, 284 ms of it in the database. "Practise next" alone was 46% of all
database time since the move. After: 106 ms for 20 students arriving together (618 ms before).

1. **Practise next** (`getSuggestedSets`, `src/lib/queries.ts`) is taken from the shared catalogue of published papers, which is
   already cached for every page and cleared the moment a paper is published. Before, each dashboard read it as the student, with
   row-level security checking 2,000+ sets one by one, and stopped at 400 sets in no order. Checked against the old code for 129
   accounts: 44 identical, 84 identical apart from the order among papers of the same date, and 1 student with 443 sets where the
   old code missed the newest paper. The new list is the newest twelve.
2. **The student's answers are read once** for the dashboard's analytics and its mistake bank (`myAnswerRows`), where each read
   them. Same rows for all 129 accounts.
3. **Leaderboards** come from one shared ranking per scope (`leaderboard_ranking`, migration 0067; kept 2 minutes), where each
   student's dashboard ranked everyone up to five times. 242 boards identical to the old ones, and 587 more comparisons on a copy
   of the database. A student's own row can now lag their latest paper by up to 2 minutes (other students' rows lagged up to 30
   minutes before).
4. **Row-level security** decides who the caller is once per statement in 52 policies (migration 0068), where it ran
   `is_staff()`, `is_admin()`, `is_teacher()` and `auth.uid()` again for every row. Proven on a copy of the live database: 11
   kinds of caller (visitor, students, teachers, admin, a non-existent account) see the same rows in all 61 tables, and may update
   and delete the same rows, before and after. Every policy was stored exactly as intended. A student's read of the paper list
   went from 125 ms to 11 ms.

0067 and 0068 were applied to our database by hand (`set role postgres`, one transaction each), as migrations are since the move.
Undo of 0068: the same 52 `alter policy` statements with the calls bare (the expressions in 0068 with every
`( SELECT f() AS f)` written `f()`).
