-- Numbers for the owner, on request (deploy/numbers/README.md).
--
-- One function that returns counts for one day (IST), and one role that may run it and nothing else. No rows, ids, emails or
-- addresses leave the database through it. Nothing here runs on a schedule: the function is called when the owner asks.
--
-- A day runs from 00:00 to 24:00 IST. What each figure means:
--   signups                 accounts created that day (profiles.created_at)
--   students_active         accounts that did at least one of: opened a paper, submitted an exam, saved practice, played a video
--                           solution, downloaded a PDF. For a past day, an account whose only action that day was practice on a
--                           set it worked on again later is not counted (learning_progress keeps the last time only).
--   papers_opened           times a signed-in student started a paper (content_access rows)
--   exams_submitted         exam-mode attempts handed in (attempts are written when the student submits)
--   practice_sets_saved     practice sets last saved that day (learning_progress.updated_at)

create or replace function public.site_numbers(p_day date)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with bounds as (
    select p_day::timestamp at time zone 'Asia/Kolkata' as s,
           (p_day + 1)::timestamp at time zone 'Asia/Kolkata' as e
  ),
  new_accounts as (
    select p.id, p.created_at from profiles p, bounds b where p.created_at >= b.s and p.created_at < b.e
  ),
  opens as (
    select c.user_id, c.set_id, c.opened_at from content_access c, bounds b where c.opened_at >= b.s and c.opened_at < b.e
  ),
  exams as (
    select a.user_id from attempts a, bounds b where a.mode = 'exam' and a.submitted_at >= b.s and a.submitted_at < b.e
  ),
  practice as (
    select l.user_id from learning_progress l, bounds b where l.updated_at >= b.s and l.updated_at < b.e
  ),
  videos as (
    select v.user_id from video_plays v, bounds b where v.played_at >= b.s and v.played_at < b.e
  ),
  pdfs as (
    select d.user_id from pdf_downloads d, bounds b where d.created_at >= b.s and d.created_at < b.e
  ),
  active as (
    select user_id from opens union select user_id from exams union select user_id from practice
    union select user_id from videos union select user_id from pdfs
  ),
  opens_named as (
    select coalesce(s.name, 'no subject') as subject, coalesce(t.name, 'no exam type') as exam_type,
           coalesce(l.name, 'no level') as level
    from opens o
    join question_sets qs on qs.id = o.set_id
    join question_papers qp on qp.id = qs.paper_id
    left join subjects s on s.id = qp.subject_id
    left join exam_types t on t.id = qp.exam_type_id
    left join levels l on l.id = s.level_id
  ),
  sources as (
    select case ss.kind when 'share' then 'a student''s share link'
                        when 'none' then 'not recorded'
                        else ss.kind || ': ' || left(coalesce(nullif(ss.value, ''), '?'), 40) end as source
    from new_accounts a join signup_sources ss on ss.user_id = a.id
  ),
  shares as (
    select coalesce(e.kind, 'other') as kind from share_events e, bounds b where e.at >= b.s and e.at < b.e
  )
  select jsonb_build_object(
    'day', p_day,
    'accounts_total', (select count(*) from profiles p, bounds b where p.created_at < b.e),
    'signups', (select count(*) from new_accounts),
    'signups_by_hour', coalesce((select jsonb_object_agg(h, n) from (
        select to_char(created_at at time zone 'Asia/Kolkata', 'HH24') as h, count(*) as n from new_accounts group by 1) x), '{}'::jsonb),
    'signup_sources', coalesce((select jsonb_agg(jsonb_build_array(source, n) order by n desc, source) from (
        select source, count(*) as n from sources group by 1 order by 2 desc, 1 limit 20) x), '[]'::jsonb),
    'signups_with_a_source_row', (select count(*) from sources),
    'students_active', (select count(*) from active where user_id is not null),
    'papers_opened', (select count(*) from opens),
    'students_who_opened_a_paper', (select count(distinct user_id) from opens),
    'papers_opened_by_hour', coalesce((select jsonb_object_agg(h, n) from (
        select to_char(opened_at at time zone 'Asia/Kolkata', 'HH24') as h, count(*) as n from opens group by 1) x), '{}'::jsonb),
    'exams_submitted', (select count(*) from exams),
    'students_who_submitted_an_exam', (select count(distinct user_id) from exams),
    'practice_sets_saved', (select count(*) from practice),
    'students_who_practised', (select count(distinct user_id) from practice),
    'video_solutions_played', (select count(*) from videos),
    'pdf_downloads', (select count(*) from pdfs),
    'share_links', coalesce((select jsonb_object_agg(kind, n) from (select kind, count(*) as n from shares group by 1) x), '{}'::jsonb),
    'top_subjects', coalesce((select jsonb_agg(jsonb_build_array(subject, n) order by n desc, subject) from (
        select subject, count(*) as n from opens_named group by 1 order by 2 desc, 1 limit 15) x), '[]'::jsonb),
    'top_exam_types', coalesce((select jsonb_agg(jsonb_build_array(exam_type, n) order by n desc, exam_type) from (
        select exam_type, count(*) as n from opens_named group by 1 order by 2 desc, 1 limit 10) x), '[]'::jsonb),
    'top_levels', coalesce((select jsonb_agg(jsonb_build_array(level, n) order by n desc, level) from (
        select level, count(*) as n from opens_named group by 1 order by 2 desc, 1 limit 10) x), '[]'::jsonb)
  );
$$;

comment on function public.site_numbers(date) is
  'Counts for one day (IST) for the owner, on request. Numbers only. Run by the role qs_numbers (deploy/numbers).';

-- The role that may run it. It is created without a login; the server sets LOGIN and a password when deploy/numbers is installed.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'qs_numbers') then
    create role qs_numbers nologin noinherit;
  end if;
end
$$;

alter role qs_numbers set statement_timeout = '15s';
alter role qs_numbers set default_transaction_read_only = on;
alter role qs_numbers connection limit 3;

revoke all on function public.site_numbers(date) from public, anon, authenticated;
grant usage on schema public to qs_numbers;
grant execute on function public.site_numbers(date) to qs_numbers;
