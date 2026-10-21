-- The teacher desk's subject page timed out ("Something went wrong on our side") ----------------------------------
--
-- teacher_set_progress and teacher_exam_progress found each question group's solution with a lateral lookup whose
-- condition was an OR (by question id for a group without a fingerprint, by fingerprint otherwise). An OR across two
-- columns cannot use either index, so every group read the whole solutions table. That was quick while the table held
-- a few hundred rows; with thousands of written solutions a subject like Maths I (thousands of groups) ran past the
-- statement timeout. Here the approved solutions are grouped once by the key a group would match ('q:' and the question
-- id, and the fingerprint when there is one), and the groups are joined to that by key: one pass, same rows, same
-- counts. has_video stays three-valued: true with a video, false with a written solution only, null with none.
-- (Supersedes 0057, whose text-comparison fix is kept: no key is ever cast to uuid.)

CREATE OR REPLACE FUNCTION public.teacher_set_progress(p_subject uuid)
 RETURNS TABLE(set_id uuid, paper_id uuid, exam_slug text, exam_name text, sort_order integer, session_date date, set_code text, groups bigint, explained bigint, with_video bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
begin
  if not (public.is_staff() or public.can_teach_subject(p_subject)) then
    raise exception 'You are not assigned to this subject.' using errcode = '42501';
  end if;

  return query
  with g as (
    select * from public._subject_groups(p_subject)
  ),
  gs as (
    select distinct g.gk, st.id as set_id, qp.id as paper_id, et.slug, et.name, et.sort_order, qp.session_date, st.set_code
    from g
    join public.questions q        on q.id = g.question_id
    join public.question_sets st   on st.id = q.set_id
    join public.question_papers qp on qp.id = st.paper_id
    join public.exam_types et      on et.id = qp.exam_type_id
  ),
  sol as (
    select k.key, bool_or(k.has_video) as has_video
    from public.solutions s
    cross join lateral (
      values ('q:' || s.question_id::text, s.video_url is not null), (s.fingerprint, s.video_url is not null)
    ) as k(key, has_video)
    where s.kind in ('official', 'authored') and s.status = 'approved' and k.key is not null
    group by k.key
  ),
  live as (
    select gs.*, sol.has_video
    from gs
    left join sol on sol.key = gs.gk
  )
  select live.set_id, live.paper_id, live.slug, live.name, live.sort_order, live.session_date, live.set_code,
         count(*), count(*) filter (where live.has_video is not null), count(*) filter (where live.has_video)
  from live
  group by live.set_id, live.paper_id, live.slug, live.name, live.sort_order, live.session_date, live.set_code
  order by live.sort_order, live.session_date desc, live.set_code;
end;
$function$;

CREATE OR REPLACE FUNCTION public.teacher_exam_progress(p_subject uuid)
 RETURNS TABLE(exam_slug text, exam_name text, sort_order integer, groups bigint, explained bigint, with_video bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
begin
  if not (public.is_staff() or public.can_teach_subject(p_subject)) then
    raise exception 'You are not assigned to this subject.' using errcode = '42501';
  end if;

  return query
  with g as (
    select * from public._subject_groups(p_subject)
  ),
  ge as (
    select distinct g.gk, et.slug, et.name, et.sort_order
    from g
    join public.questions q        on q.id = g.question_id
    join public.question_sets st   on st.id = q.set_id
    join public.question_papers qp on qp.id = st.paper_id
    join public.exam_types et      on et.id = qp.exam_type_id
  ),
  sol as (
    select k.key, bool_or(k.has_video) as has_video
    from public.solutions s
    cross join lateral (
      values ('q:' || s.question_id::text, s.video_url is not null), (s.fingerprint, s.video_url is not null)
    ) as k(key, has_video)
    where s.kind in ('official', 'authored') and s.status = 'approved' and k.key is not null
    group by k.key
  ),
  live as (
    select ge.*, sol.has_video
    from ge
    left join sol on sol.key = ge.gk
  )
  select live.slug, live.name, live.sort_order,
         count(*), count(*) filter (where live.has_video is not null), count(*) filter (where live.has_video)
  from live
  group by live.slug, live.name, live.sort_order
  order by live.sort_order;
end;
$function$;

revoke execute on function public.teacher_set_progress(uuid) from public, anon;
grant execute on function public.teacher_set_progress(uuid) to authenticated;
revoke execute on function public.teacher_exam_progress(uuid) from public, anon;
grant execute on function public.teacher_exam_progress(uuid) to authenticated;
