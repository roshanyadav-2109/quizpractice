-- The teacher desk's "in review" counts video solutions only ------------------------------------------------------
--
-- 0065 made progress count a question as done only when it has an approved video, but "in review" still counted any
-- submitted explanation, so a written one waiting for review showed on the desk as video work in review. Now a group
-- is in review when a video solution for it is submitted and waiting. Rows, columns and grants are unchanged.

create or replace function public.teacher_subject_summary(p_teacher uuid default null)
returns table (
  program_id   uuid,
  program_name text,
  level_name   text,
  subject_id   uuid,
  subject_slug text,
  subject_name text,
  valid        boolean,
  questions    int,
  groups       int,
  explained    int,
  with_video   int,
  in_review    int
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  who uuid := coalesce(p_teacher, auth.uid());
begin
  if who is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if who is distinct from auth.uid() and not public.is_admin() then
    raise exception 'Only an admin can see another teacher''s subjects.' using errcode = '42501';
  end if;

  return query
  select ta.program_id, pr.name, l.name, sb.id, sb.slug, sb.name,
         l.program_id = ta.program_id,
         coalesce(c.questions, 0), coalesce(c.groups, 0), coalesce(c.explained, 0),
         coalesce(c.with_video, 0), coalesce(c.in_review, 0)
  from public.teacher_assignments ta
  join public.subjects sb on sb.id = ta.subject_id
  join public.levels l    on l.id = sb.level_id
  join public.programs pr on pr.id = ta.program_id
  left join lateral (
    with g as (
      select * from public._subject_groups(sb.id)
    ),
    keys as (
      select g.gk, min(g.question_id::text)::uuid as qid from g group by g.gk
    ),
    gs as (
      select k.gk, s.status, s.submitted_at, s.video_url
      from keys k join public.solutions s on s.question_id = k.qid
      where k.gk like 'q:%' and s.kind in ('official', 'authored')
      union all
      select k.gk, s.status, s.submitted_at, s.video_url
      from keys k join public.solutions s on s.fingerprint = k.gk
      where k.gk not like 'q:%' and s.kind in ('official', 'authored')
    ),
    per as (
      select gs.gk,
             bool_or(gs.status = 'approved') as live,
             bool_or(gs.status = 'approved' and gs.video_url is not null) as video,
             bool_or(gs.status = 'pending' and gs.submitted_at is not null and gs.video_url is not null) as review
      from gs group by gs.gk
    )
    select (select count(*) from g)::int as questions,
           (select count(*) from keys)::int as groups,
           (select count(*) from per where video)::int as explained,
           (select count(*) from per where video)::int as with_video,
           (select count(*) from per where review)::int as in_review
  ) c on true
  where ta.teacher_id = who
  order by pr.sort_order, l.sort_order, sb.sort_order, sb.name;
end;
$$;
