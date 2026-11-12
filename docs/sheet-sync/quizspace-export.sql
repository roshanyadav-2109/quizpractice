-- Read-only export of this site's accounts for the Unknown IITians users sheet
-- (see docs/sheet-sync/README.md). Locked by a secret token: the function refuses
-- any call whose token's SHA-256 is not in sheet_export_key. It returns emails, names, phone numbers, dates, where
-- each account came from and how much it has used the site — nothing else — and changes nothing.

create table if not exists public.sheet_export_key (
  token_hash text primary key,
  created_at timestamptz not null default now()
);
alter table public.sheet_export_key enable row level security;
revoke all on public.sheet_export_key from anon, authenticated;

create or replace function public.sheet_check_token(p_token text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_token is not null and exists (
    select 1 from public.sheet_export_key
    where token_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex'));
$$;
revoke all on function public.sheet_check_token(text) from public, anon, authenticated;

-- What the sheet shows about each person's use of Quiz Space, beyond the account itself, for a list of accounts at once.
-- One definition, used by the live feed (sheet_user_payload) and the nightly export (sheet_export), so the two agree:
--   source            where the account came from (signup_sources, migration 0072), as signup_source_text writes it
--   landing           the first page its browser opened
--   last_active       the latest moment of any use: a paper opened, started or submitted, an answer reviewed, code run,
--                     a video or song played, a search, a discussion, a visit while signed in, a sign-in
--   days_active       on how many days (India time) any of those happened
--   papers_submitted  papers submitted, retakes included
--   brought_in        accounts made through this person's shared links (share_credits)
--   preparing_for     the subject and exam opened or started most in the last 7 days (latest first on a tie)
--   weakest_subject   the subject with the lowest share of right answers on the first submitted attempt of each paper,
--                     at least 10 answered; retakes left out (they repeat answers already seen)
create or replace function public.sheet_quizspace_stats(p_users uuid[])
returns table (user_id uuid, source text, landing text, last_active timestamptz, days_active int, papers_submitted int,
               brought_in int, preparing_for text, weakest_subject text)
language sql
stable
security definer
set search_path = ''
as $$
  with people as (
    select distinct unnest(p_users) as pid
  ),
  moments as (
    select a.user_id as pid, a.started_at as t from public.attempts a where a.user_id = any (p_users)
    union all select a.user_id, a.submitted_at from public.attempts a where a.user_id = any (p_users) and a.submitted_at is not null
    union all select c.user_id, c.opened_at from public.content_access c where c.user_id = any (p_users)
    union all select r.user_id, r.at from public.code_runs r where r.user_id = any (p_users)
    union all select q.user_id, q.reviewed_at from public.question_reviews q where q.user_id = any (p_users)
    union all select v.user_id, v.played_at from public.video_plays v where v.user_id = any (p_users)
    union all select h.user_id, h.at from public.search_hits h where h.user_id = any (p_users)
    union all select d.user_id, d.created_at from public.discussions d where d.user_id = any (p_users)
    union all select pr.user_id, pr.first_at from public.paper_receipts pr where pr.user_id = any (p_users)
    union all select pr.user_id, pr.last_at from public.paper_receipts pr where pr.user_id = any (p_users)
    union all select lp.user_id, lp.updated_at from public.learning_progress lp where lp.user_id = any (p_users)
    union all select m.user_id, m.started_at from public.music_plays m where m.user_id = any (p_users)
    union all select m.user_id, m.last_at from public.music_plays m where m.user_id = any (p_users)
    union all select ds.user_id, ds.seen_at from public.device_sightings ds where ds.user_id = any (p_users)
    union all select u.id, u.created_at from auth.users u where u.id = any (p_users)
    union all select u.id, u.last_sign_in_at from auth.users u where u.id = any (p_users) and u.last_sign_in_at is not null
  ),
  activity as (
    select mo.pid, max(mo.t) as last_active, count(distinct (mo.t at time zone 'Asia/Kolkata')::date)::int as days_active
    from moments mo where mo.t is not null group by 1
  ),
  papers as (
    select a.user_id as pid, count(*)::int as n
    from public.attempts a where a.user_id = any (p_users) and a.submitted_at is not null group by 1
  ),
  credits as (
    select c.sharer_id as pid, count(*)::int as n from public.share_credits() c where c.sharer_id = any (p_users) group by 1
  ),
  recent as (
    select x.pid, sub.name as subject, et.name as exam, x.t
    from (
      select c.user_id as pid, c.set_id, c.opened_at as t from public.content_access c
      where c.user_id = any (p_users) and c.opened_at > now() - interval '7 days'
      union all
      select a.user_id, a.set_id, a.started_at from public.attempts a
      where a.user_id = any (p_users) and a.started_at > now() - interval '7 days'
    ) x
    join public.question_sets st on st.id = x.set_id
    join public.question_papers qp on qp.id = st.paper_id
    join public.subjects sub on sub.id = qp.subject_id
    join public.exam_types et on et.id = qp.exam_type_id
  ),
  preparing as (
    select distinct on (g.pid) g.pid, g.subject || ' · ' || g.exam as label
    from (select r.pid, r.subject, r.exam, count(*) as n, max(r.t) as last_t from recent r group by 1, 2, 3) g
    order by g.pid, g.n desc, g.last_t desc, g.subject, g.exam
  ),
  firsts as (
    select distinct on (a.user_id, a.set_id) a.id, a.user_id as pid, a.set_id
    from public.attempts a
    where a.user_id = any (p_users) and a.submitted_at is not null
    order by a.user_id, a.set_id, a.started_at, a.id
  ),
  marks as (
    select f.pid, qp.subject_id, count(*) filter (where aa.is_correct) as correct, count(*) as answered
    from firsts f
    join public.question_sets st on st.id = f.set_id
    join public.question_papers qp on qp.id = st.paper_id
    join public.attempt_answers aa on aa.attempt_id = f.id
    where aa.response is not null and jsonb_typeof(aa.response) <> 'null' and aa.is_correct is not null
    group by 1, 2
    having count(*) >= 10
  ),
  weakest as (
    select distinct on (m.pid) m.pid,
           sub.name || ' · ' || round(100.0 * m.correct / m.answered)::int || '% (' || m.answered || ' answered)' as label
    from marks m join public.subjects sub on sub.id = m.subject_id
    order by m.pid, m.correct::numeric / m.answered, m.answered desc, sub.name
  )
  select pe.pid, public.signup_source_text(pe.pid), ss.landing, ac.last_active, coalesce(ac.days_active, 0),
         coalesce(pa.n, 0), coalesce(cr.n, 0), pp.label, wk.label
  from people pe
  left join activity ac on ac.pid = pe.pid
  left join papers pa on pa.pid = pe.pid
  left join credits cr on cr.pid = pe.pid
  left join preparing pp on pp.pid = pe.pid
  left join weakest wk on wk.pid = pe.pid
  left join public.signup_sources ss on ss.user_id = pe.pid;
$$;
revoke all on function public.sheet_quizspace_stats(uuid[]) from public, anon, authenticated;

-- The export's columns changed (the use of Quiz Space after the account's own), so it is made again: drop and create,
-- in one transaction, so the nightly sync never finds it missing. A page is at most 1000 accounts, the data API's own
-- limit, so each call stays well inside the anonymous role's 3-second limit.
drop function if exists public.sheet_export(text, uuid, int);
create function public.sheet_export(p_token text, p_after uuid default null, p_limit int default 1000)
returns table (id uuid, email text, name text, phone text, created_at timestamptz,
               last_login timestamptz, provider text, role text,
               source text, landing text, last_active timestamptz, days_active int, papers_submitted int,
               brought_in int, preparing_for text, weakest_subject text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare anchor timestamptz;
begin
  if not public.sheet_check_token(p_token) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  -- Pages run in sign-up order (oldest first), so the sheet's tab, rewritten from these pages each night, stays in
  -- sign-up order. The caller still passes the last id it got; that account's sign-up time is where the next page starts.
  if p_after is not null then
    select u.created_at into anchor from auth.users u where u.id = p_after;
  end if;
  return query
    with page as (
      select u.id as pid, lower(btrim(u.email))::text as pemail,
             coalesce(p.display_name, nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), nullif(btrim(u.raw_user_meta_data ->> 'name'), ''))::text as pname,
             u.created_at as pcreated, u.last_sign_in_at as plast,
             (u.raw_app_meta_data ->> 'provider')::text as pprovider, p.role::text as prole
      from auth.users u
      left join public.profiles p on p.id = u.id
      where u.email is not null
        and (p_after is null
             or (anchor is not null and (u.created_at, u.id) > (anchor, p_after))
             or (anchor is null and u.id > p_after))
      order by u.created_at, u.id
      limit least(greatest(p_limit, 1), 1000)
    )
    select pg.pid, pg.pemail, pg.pname, null::text, pg.pcreated, pg.plast, pg.pprovider, pg.prole,
           st.source, st.landing, st.last_active, st.days_active, st.papers_submitted, st.brought_in,
           st.preparing_for, st.weakest_subject
    from page pg
    left join public.sheet_quizspace_stats(array(select pg2.pid from page pg2)) st on st.user_id = pg.pid
    order by pg.pcreated, pg.pid;
end;
$$;
revoke all on function public.sheet_export(text, uuid, int) from public;
grant execute on function public.sheet_export(text, uuid, int) to anon;
