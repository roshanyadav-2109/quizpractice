-- The teacher desk crashed for teachers of Programming in Python ("Something went wrong on our side") ------------
--
-- teacher_set_progress and teacher_exam_progress join solutions to a question group by turning the group's key
-- into a uuid: `gk like 'q:%' and s.question_id = substring(gk from 3)::uuid`. The `like` is meant to guard the
-- cast, but SQL does not promise to test it first. A key that is a fingerprint ("v1:" and 32 hex digits) gives
-- ":1f09..." after the first two characters; whenever the planner evaluated the cast on such a key the whole call
-- failed with "invalid input syntax for type uuid". It had been working by luck of the plan and stopped when new
-- papers changed it. Comparing as text needs no cast, so it cannot fail, and returns exactly the same rows.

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
  live as (
    select gs.*, s.has_video
    from gs
    left join lateral (
      select s.video_url is not null as has_video
      from public.solutions s
      where ((gs.gk like 'q:%' and s.question_id::text = substring(gs.gk from 3))
          or (gs.gk not like 'q:%' and s.fingerprint = gs.gk))
        and s.kind in ('official', 'authored') and s.status = 'approved'
      order by (s.video_url is not null) desc
      limit 1
    ) s on true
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
  live as (
    select ge.*, s.has_video
    from ge
    left join lateral (
      select s.video_url is not null as has_video
      from public.solutions s
      where ((ge.gk like 'q:%' and s.question_id::text = substring(ge.gk from 3))
          or (ge.gk not like 'q:%' and s.fingerprint = ge.gk))
        and s.kind in ('official', 'authored') and s.status = 'approved'
      order by (s.video_url is not null) desc
      limit 1
    ) s on true
  )
  select live.slug, live.name, live.sort_order,
         count(*), count(*) filter (where live.has_video is not null), count(*) filter (where live.has_video)
  from live
  group by live.slug, live.name, live.sort_order
  order by live.sort_order;
end;
$function$;
