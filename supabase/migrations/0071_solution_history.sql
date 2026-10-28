-- The history of every explanation, and the report behind /admin/solutions/stats.
--
-- An explanation's row keeps only where it stands now and its latest dates (made, submitted, reviewed): a rejection
-- followed by a resubmission, an edit, an unpublishing or a deletion leaves no trace. From here on every such change is
-- written to solution_events by a trigger, with who did it. The trigger never stops a save: if writing the history
-- fails, the save goes through and the database logs a warning.
--
-- The history before this migration is rebuilt from the dates the rows keep (rebuilt = true): when each was made, its
-- latest submission and its latest review. Earlier rounds of the same explanation are not known.
--
-- Written by the trigger, read only by the server (the service role): no policies, no grants.

create table if not exists public.solution_events (
  id          bigint generated always as identity primary key,
  -- Not a foreign key: a deleted explanation keeps its history.
  solution_id uuid not null,
  question_id uuid,
  author_id   uuid,
  -- Who did it: the signed-in person, the reviewer for a review, null for the server and imports.
  actor_id    uuid,
  at          timestamptz not null default now(),
  -- created; edited (at most one a 10 minutes per explanation: the studio saves as the teacher types); submitted for
  -- review; withdrawn back to a draft; approved; rejected; unpublished (rejected after being live); deleted.
  action      text not null check (action in ('created', 'edited', 'submitted', 'withdrawn', 'approved', 'rejected', 'unpublished', 'deleted')),
  video       boolean not null,
  kind        text not null,
  -- The reviewer's note, on a review.
  note        text,
  rebuilt     boolean not null default false
);

create index if not exists solution_events_at_idx on public.solution_events (at desc);
create index if not exists solution_events_author_idx on public.solution_events (author_id, at desc);
create index if not exists solution_events_solution_idx on public.solution_events (solution_id, at desc);

alter table public.solution_events enable row level security;
revoke all on public.solution_events from anon, authenticated;

create or replace function public.solutions_log_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor  uuid := auth.uid();
  v_events text[] := '{}';
begin
  if tg_op = 'DELETE' then
    insert into public.solution_events (solution_id, question_id, author_id, actor_id, action, video, kind)
    values (old.id, old.question_id, old.author_id, v_actor, 'deleted', coalesce(old.video_url, '') <> '', old.kind::text);
    return null;
  end if;

  if tg_op = 'INSERT' then
    v_events := array['created'];
    if new.status = 'pending' and new.submitted_at is not null then v_events := v_events || 'submitted'::text; end if;
    if new.status = 'approved' then v_events := v_events || 'approved'::text; end if;
    if new.status = 'rejected' then v_events := v_events || 'rejected'::text; end if;
  else
    if new.status is distinct from old.status then
      if new.status = 'approved' then
        v_events := v_events || 'approved'::text;
      elsif new.status = 'rejected' then
        v_events := v_events || (case when old.status = 'approved' then 'unpublished' else 'rejected' end);
      elsif new.submitted_at is not null then
        v_events := v_events || 'submitted'::text;
      else
        v_events := v_events || 'withdrawn'::text;
      end if;
    elsif new.status = 'pending' and new.submitted_at is distinct from old.submitted_at then
      v_events := v_events || (case when new.submitted_at is null then 'withdrawn' else 'submitted' end);
    end if;
    -- A change of words or video, unless it came as a submission (one event), and not again within 10 minutes.
    if (new.body is distinct from old.body or new.video_url is distinct from old.video_url)
       and not ('submitted' = any (v_events))
       and not exists (
         select 1 from public.solution_events e
         where e.solution_id = new.id and e.action = 'edited' and e.at > now() - interval '10 minutes'
       ) then
      v_events := v_events || 'edited'::text;
    end if;
  end if;

  if cardinality(v_events) = 0 then
    return null;
  end if;

  insert into public.solution_events (solution_id, question_id, author_id, actor_id, action, video, kind, note)
  select new.id, new.question_id, new.author_id,
         case when a in ('approved', 'rejected', 'unpublished') then coalesce(new.reviewed_by, v_actor) else v_actor end,
         a, coalesce(new.video_url, '') <> '', new.kind::text,
         case when a in ('approved', 'rejected', 'unpublished') then new.review_note end
  from unnest(v_events) as a;
  return null;
exception when others then
  raise warning 'explanation history not kept (%): %', tg_op, sqlerrm;
  return null;
end;
$$;

revoke all on function public.solutions_log_event() from public, anon, authenticated;

drop trigger if exists solutions_history on public.solutions;
create trigger solutions_history
  after insert or update or delete on public.solutions
  for each row execute function public.solutions_log_event();

-- The history so far, from the dates each row keeps.
insert into public.solution_events (solution_id, question_id, author_id, actor_id, at, action, video, kind, rebuilt)
select id, question_id, author_id, author_id, created_at, 'created', coalesce(video_url, '') <> '', kind::text, true
from public.solutions;

insert into public.solution_events (solution_id, question_id, author_id, actor_id, at, action, video, kind, rebuilt)
select id, question_id, author_id, author_id, submitted_at, 'submitted', coalesce(video_url, '') <> '', kind::text, true
from public.solutions
where submitted_at is not null;

insert into public.solution_events (solution_id, question_id, author_id, actor_id, at, action, video, kind, note, rebuilt)
select id, question_id, author_id, reviewed_by, reviewed_at, status::text, coalesce(video_url, '') <> '', kind::text, review_note, true
from public.solutions
where reviewed_at is not null and status in ('approved', 'rejected');

-- Live without a review: imported, or from a teacher allowed to publish without one.
insert into public.solution_events (solution_id, question_id, author_id, actor_id, at, action, video, kind, rebuilt)
select id, question_id, author_id, author_id, coalesce(submitted_at, created_at), 'approved', coalesce(video_url, '') <> '', kind::text, true
from public.solutions
where status = 'approved' and reviewed_at is null;

-- A question as people name it: subject · exam · sitting · question number.
create or replace function public.question_label(p_question uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select concat_ws(' · ', sub.name, et.name, to_char(qp.session_date, 'DD Mon YYYY'), 'Q' || q.number)
  from public.questions q
  join public.question_sets st on st.id = q.set_id
  join public.question_papers qp on qp.id = st.paper_id
  left join public.subjects sub on sub.id = qp.subject_id
  left join public.exam_types et on et.id = qp.exam_type_id
  where q.id = p_question
$$;

-- Everything /admin/solutions/stats shows, in one call: where every explanation stands now, what happened since
-- p_since (from the history), each teacher, each subject's coverage, the review queue, the reviewers, the video uploads,
-- what students watch and read, and the latest events. p_author narrows it to one teacher.
create or replace function public.solution_report(p_since timestamptz, p_author uuid default null)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with sol as (
    select s.*, coalesce(s.video_url, '') <> '' as v,
           (s.status = 'pending' and (s.submitted_at is not null or s.kind <> 'authored')) as in_review,
           (s.status = 'pending' and s.submitted_at is null and s.kind = 'authored') as draft
    from public.solutions s
    where p_author is null or s.author_id = p_author
  ),
  ev as (
    select e.* from public.solution_events e
    where e.at >= p_since and (p_author is null or e.author_id = p_author)
  ),
  people as (
    select distinct pid from (
      select author_id as pid from public.solutions where author_id is not null
      union select id from public.profiles where role = 'teacher'
      union select teacher_id from public.teacher_assignments
    ) x
    where pid is not null and (p_author is null or pid = p_author)
  ),
  -- Coverage: published questions on published papers, and the live explanations each shows (its own, or a copy's).
  -- Which copies share is public.fingerprint_shareable, worked out here for all questions at once (asked one question at
  -- a time it costs over a second): an admin's decision on the fingerprint, else shared unless two questions of the same
  -- set have it.
  same_set as (
    select distinct fingerprint from (
      select fingerprint from public.questions
      where fingerprint is not null and p_author is null
      group by fingerprint, set_id having count(*) > 1
    ) d
  ),
  live_q as (
    select q.id, qp.subject_id,
           case when q.fingerprint is not null and coalesce(o.decision = 'allow', d.fingerprint is null) then q.fingerprint end as fp
    from public.questions q
    join public.question_sets st on st.id = q.set_id
    join public.question_papers qp on qp.id = st.paper_id
    left join public.fingerprint_overrides o on o.fingerprint = q.fingerprint
    left join same_set d on d.fingerprint = q.fingerprint
    where q.status = 'published' and qp.status = 'published' and p_author is null
  ),
  live_s as (
    select question_id, fingerprint, coalesce(video_url, '') <> '' as v
    from public.solutions where status = 'approved' and p_author is null
  ),
  shows as (
    select lq.subject_id, lq.id, ls.v from live_q lq join live_s ls on ls.question_id = lq.id
    union all
    select lq.subject_id, lq.id, ls.v from live_q lq join live_s ls on ls.fingerprint = lq.fp where lq.fp is not null
  ),
  per_q as (
    select subject_id, id, bool_or(not v) as written, bool_or(v) as video from shows group by 1, 2
  ),
  -- Where each subject's explanations stand, in one pass.
  per_subject as (
    select qp.subject_id,
           count(*) filter (where s.in_review) as in_review,
           count(*) filter (where s.draft) as drafts,
           count(*) filter (where s.status = 'approved' and s.author_id is not null) as live_by_teachers
    from sol s
    join public.questions q on q.id = s.question_id
    join public.question_sets st on st.id = q.set_id
    join public.question_papers qp on qp.id = st.paper_id
    where p_author is null
    group by 1
  )
  select jsonb_build_object(
    'now', (
      select jsonb_build_object(
        'live_written', count(*) filter (where status = 'approved' and not v),
        'live_video', count(*) filter (where status = 'approved' and v),
        'review_written', count(*) filter (where in_review and not v),
        'review_video', count(*) filter (where in_review and v),
        'draft_written', count(*) filter (where draft and not v),
        'draft_video', count(*) filter (where draft and v),
        'rejected_written', count(*) filter (where status = 'rejected' and not v),
        'rejected_video', count(*) filter (where status = 'rejected' and v),
        'live_imported', count(*) filter (where status = 'approved' and author_id is null),
        'live_by_teachers', count(*) filter (where status = 'approved' and author_id is not null),
        'oldest_review', min(submitted_at) filter (where in_review),
        'oldest_review_hours', round((extract(epoch from now() - min(submitted_at) filter (where in_review)) / 3600)::numeric, 1),
        'questions_published', (select count(*) from live_q),
        'questions_with_any', (select count(*) from per_q),
        'questions_with_written', (select count(*) from per_q where written),
        'questions_with_video', (select count(*) from per_q where video)
      ) from sol
    ),
    'activity', coalesce((
      select jsonb_object_agg(action, jsonb_build_object('written', w, 'video', vv)) from (
        select action, count(*) filter (where not video) as w, count(*) filter (where video) as vv from ev group by action
      ) x
    ), '{}'::jsonb),
    'days', coalesce((
      select jsonb_agg(row_to_json(x) order by x.day desc) from (
        select (at at time zone 'Asia/Kolkata')::date as day,
               count(*) filter (where action = 'created' and not video) as created_w,
               count(*) filter (where action = 'created' and video) as created_v,
               count(*) filter (where action = 'submitted' and not video) as submitted_w,
               count(*) filter (where action = 'submitted' and video) as submitted_v,
               count(*) filter (where action = 'approved' and not video) as approved_w,
               count(*) filter (where action = 'approved' and video) as approved_v,
               count(*) filter (where action in ('rejected', 'unpublished')) as rejected,
               count(*) filter (where action = 'edited') as edited,
               count(*) filter (where action = 'deleted') as deleted,
               count(distinct actor_id) filter (where action in ('created', 'edited', 'submitted') and author_id is not null) as teachers
        from ev group by 1
      ) x
    ), '[]'::jsonb),
    'teachers', coalesce((
      select jsonb_agg(row_to_json(x) order by x.live + x.review + x.draft desc, x.name) from (
        select pe.pid as id, pr.display_name as name, pr.email, pr.role::text as role, pr.auto_publish,
          (select string_agg(distinct sub.name, ', ') from public.teacher_assignments ta join public.subjects sub on sub.id = ta.subject_id where ta.teacher_id = pe.pid) as subjects,
          (select count(*) from public.solutions s where s.author_id = pe.pid and s.status = 'approved') as live,
          (select count(*) from public.solutions s where s.author_id = pe.pid and s.status = 'approved' and coalesce(s.video_url, '') <> '') as live_video,
          (select count(*) from public.solutions s where s.author_id = pe.pid and s.status = 'pending' and s.submitted_at is not null) as review,
          (select count(*) from public.solutions s where s.author_id = pe.pid and s.status = 'pending' and s.submitted_at is not null and coalesce(s.video_url, '') <> '') as review_video,
          (select count(*) from public.solutions s where s.author_id = pe.pid and s.status = 'pending' and s.submitted_at is null) as draft,
          (select count(*) from public.solutions s where s.author_id = pe.pid and s.status = 'rejected') as rejected,
          (select count(*) from public.solution_events e where e.author_id = pe.pid and e.at >= p_since and e.action = 'created') as made,
          (select count(*) from public.solution_events e where e.author_id = pe.pid and e.at >= p_since and e.action = 'submitted') as submitted,
          (select count(*) from public.solution_events e where e.author_id = pe.pid and e.at >= p_since and e.action = 'approved') as approved,
          (select count(*) from public.solution_events e where e.author_id = pe.pid and e.at >= p_since and e.action in ('rejected', 'unpublished')) as turned_down,
          (select count(*) from public.solution_events e where e.author_id = pe.pid and e.at >= p_since and e.action = 'edited') as edits,
          (select round((extract(epoch from percentile_cont(0.5) within group (order by s.reviewed_at - s.submitted_at)) / 3600)::numeric, 1)
             from public.solutions s where s.author_id = pe.pid and s.reviewed_at is not null and s.submitted_at is not null and s.reviewed_at >= s.submitted_at) as review_hours,
          (select min(s.submitted_at) from public.solutions s where s.author_id = pe.pid and s.status = 'pending' and s.submitted_at is not null) as waiting_since,
          (select round((extract(epoch from now() - min(s.submitted_at)) / 3600)::numeric, 1)
             from public.solutions s where s.author_id = pe.pid and s.status = 'pending' and s.submitted_at is not null) as waiting_hours,
          (select min(s.created_at) from public.solutions s where s.author_id = pe.pid) as first_at,
          greatest(
            (select max(e.at) from public.solution_events e where e.actor_id = pe.pid),
            (select max(u.updated_at) from public.video_uploads u where u.teacher_id = pe.pid)
          ) as last_active,
          (select count(*) from public.video_uploads u where u.teacher_id = pe.pid) as uploads,
          (select count(*) from public.video_uploads u where u.teacher_id = pe.pid and u.status <> 'done') as uploads_unfinished,
          (select round(coalesce(sum(u.bytes_total), 0) / 1048576.0) from public.video_uploads u where u.teacher_id = pe.pid) as upload_mb,
          (select count(*) from public.explanation_claims c where c.teacher_id = pe.pid and c.expires_at > now()) as claims,
          (select count(*) from public.video_plays vp join public.solutions s on s.id = vp.solution_id where s.author_id = pe.pid) as plays,
          (select count(distinct vp.user_id) from public.video_plays vp join public.solutions s on s.id = vp.solution_id where s.author_id = pe.pid) as watchers
        from people pe
        left join public.profiles pr on pr.id = pe.pid
      ) x
    ), '[]'::jsonb),
    'subjects', coalesce((
      select jsonb_agg(row_to_json(x) order by x.questions desc) from (
        select sub.id, sub.name,
               count(distinct lq.id) as questions,
               count(distinct pq.id) as with_any,
               count(distinct pq.id) filter (where pq.written) as with_written,
               count(distinct pq.id) filter (where pq.video) as with_video,
               coalesce(max(ps.in_review), 0) as in_review,
               coalesce(max(ps.drafts), 0) as drafts,
               coalesce(max(ps.live_by_teachers), 0) as live_by_teachers
        from live_q lq
        join public.subjects sub on sub.id = lq.subject_id
        left join per_q pq on pq.id = lq.id
        left join per_subject ps on ps.subject_id = sub.id
        group by sub.id, sub.name
      ) x
    ), '[]'::jsonb),
    'queue', coalesce((
      select jsonb_agg(row_to_json(x) order by x.submitted_at nulls first) from (
        select s.id, s.question_id, public.question_label(s.question_id) as question, s.v as video, s.kind::text as kind,
               s.submitted_at, s.created_at, s.review_note as note, pr.display_name as author, s.author_id,
               round((extract(epoch from now() - coalesce(s.submitted_at, s.created_at)) / 3600)::numeric, 1) as waiting_hours
        from sol s left join public.profiles pr on pr.id = s.author_id
        where s.in_review
        order by s.submitted_at nulls first
        limit case when p_author is null then 60 else 500 end
      ) x
    ), '[]'::jsonb),
    'ages', (
      select jsonb_build_object(
        'day', count(*) filter (where now() - submitted_at < interval '1 day'),
        'three', count(*) filter (where now() - submitted_at >= interval '1 day' and now() - submitted_at < interval '3 days'),
        'week', count(*) filter (where now() - submitted_at >= interval '3 days' and now() - submitted_at < interval '7 days'),
        'older', count(*) filter (where now() - submitted_at >= interval '7 days')
      ) from sol where in_review and submitted_at is not null
    ),
    'reviewers', coalesce((
      select jsonb_agg(row_to_json(x) order by x.approved + x.rejected desc) from (
        select pr.display_name as name, e.actor_id,
               count(*) filter (where e.action = 'approved') as approved,
               count(*) filter (where e.action in ('rejected', 'unpublished')) as rejected,
               max(e.at) as last_at
        from ev e left join public.profiles pr on pr.id = e.actor_id
        where e.action in ('approved', 'rejected', 'unpublished') and e.author_id is not null
        group by 1, 2
      ) x
    ), '[]'::jsonb),
    'uploads', coalesce((
      select jsonb_agg(row_to_json(x) order by x.created_at desc) from (
        select u.created_at, u.updated_at, u.title, u.status, u.error, u.youtube_video_id, u.privacy,
               round(u.bytes_total / 1048576.0) as mb, pr.display_name as teacher, u.teacher_id,
               public.question_label(u.question_id) as question
        from public.video_uploads u left join public.profiles pr on pr.id = u.teacher_id
        where u.created_at >= p_since and (p_author is null or u.teacher_id = p_author)
        order by u.created_at desc
        limit 200
      ) x
    ), '[]'::jsonb),
    'upload_status', coalesce((
      select jsonb_object_agg(status, n) from (
        select status, count(*) as n from public.video_uploads u
        where u.created_at >= p_since and (p_author is null or u.teacher_id = p_author) group by 1
      ) x
    ), '{}'::jsonb),
    'watched', coalesce((
      select jsonb_agg(row_to_json(x) order by x.plays desc) from (
        select vp.solution_id, public.question_label(vp.question_id) as question, pr.display_name as teacher,
               count(*) as plays, count(distinct vp.user_id) as students, max(vp.played_at) as last_at
        from public.video_plays vp
        left join public.solutions s on s.id = vp.solution_id
        left join public.profiles pr on pr.id = s.author_id
        where vp.played_at >= p_since and (p_author is null or s.author_id = p_author)
        group by 1, 2, 3
        order by count(*) desc
        limit 50
      ) x
    ), '[]'::jsonb),
    'reading', coalesce((
      select jsonb_agg(row_to_json(x) order by x.day desc) from (
        select coalesce(r.day, p.day) as day, coalesce(r.read, 0) as read, coalesce(r.readers, 0) as readers,
               coalesce(p.plays, 0) as video_plays, coalesce(p.watchers, 0) as watchers
        from (
          select (opened_at at time zone 'Asia/Kolkata')::date as day, sum(explanations_read) as read,
                 count(distinct user_id) filter (where explanations_read > 0) as readers
          from public.content_access where opened_at >= p_since group by 1
        ) r
        full join (
          select (played_at at time zone 'Asia/Kolkata')::date as day, count(*) as plays, count(distinct user_id) as watchers
          from public.video_plays where played_at >= p_since group by 1
        ) p on p.day = r.day
        where p_author is null
      ) x
    ), '[]'::jsonb),
    'youtube', (
      select jsonb_build_object('channel', channel_title, 'connected_at', connected_at, 'last_ok_at', last_ok_at, 'last_error', last_error)
      from public.youtube_connection limit 1
    ),
    'feed', coalesce((
      select jsonb_agg(row_to_json(x) order by x.at desc) from (
        select e.at, e.action, e.video, e.kind, e.note, e.rebuilt, e.solution_id, e.question_id,
               public.question_label(e.question_id) as question,
               au.display_name as author, e.author_id, ac.display_name as actor
        from ev e
        left join public.profiles au on au.id = e.author_id
        left join public.profiles ac on ac.id = e.actor_id
        where e.author_id is not null or e.action not in ('created', 'approved') or not e.rebuilt
        order by e.at desc
        limit case when p_author is null then 300 else 1000 end
      ) x
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.question_label(uuid) from public, anon, authenticated;
revoke all on function public.solution_report(timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.question_label(uuid) to service_role;
grant execute on function public.solution_report(timestamptz, uuid) to service_role;
