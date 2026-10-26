-- The dashboard's leaderboards, ranked once and shared ---------------------------------------------------------------
--
-- leaderboard() ranks every student of a scope on each call, and the dashboard asks for up to five boards, cached per
-- student: each student's first visit, and every visit after a submit, ranked everyone up to five times over. In the
-- load test of 2026-10-26 that was about an eighth of the database's work. The ranking is the same for everyone; only
-- "you" differs. leaderboard_ranking() returns a scope's whole ranking with each student's id, for the server alone,
-- which keeps it a few minutes per scope and marks the caller's own row itself (getLeaderboard in src/lib/queries.ts).
-- Same students, ranks and figures as leaderboard(), whose body this repeats; students of equal rank come in a fixed
-- order (more papers first, then by id) rather than in any order. leaderboard() itself is unchanged.

create or replace function public.leaderboard_ranking(scope text default 'overall', scope_key text default null, min_papers int default 1)
returns table (user_id uuid, rank bigint, display_name text, avatar_url text, papers bigint, avg_percentage numeric)
language sql stable security definer set search_path = public
as $$
  with best as (
    select a.user_id, a.set_id, max(a.score / a.max_score) as ratio
    from public.attempts a
    join public.question_sets   qs on qs.id = a.set_id
    join public.question_papers qp on qp.id = qs.paper_id
    join public.subjects        s  on s.id  = qp.subject_id
    join public.levels          l  on l.id  = s.level_id
    join public.programs        pr on pr.id = l.program_id
    join public.exam_types      et on et.id = qp.exam_type_id
    where a.submitted_at is not null
      and a.max_score > 0
      and case scope
            when 'overall' then true
            when 'subject' then s.slug  = scope_key
            when 'exam'    then et.slug = scope_key
            when 'level'   then l.id::text = scope_key
            when 'program' then pr.slug = scope_key
            else false
          end
    group by a.user_id, a.set_id
  ),
  per_student as (
    select b.user_id, count(*) as papers, avg(b.ratio) as avg_ratio
    from best b
    join public.profiles p on p.id = b.user_id and p.role = 'student'
    group by b.user_id
    having count(*) >= greatest(min_papers, 1)
  ),
  ranked as (
    select ps.*, rank() over (order by ps.avg_ratio desc, ps.papers desc) as rnk
    from per_student ps
  )
  select
    r.user_id,
    r.rnk,
    coalesce(nullif(p.display_name, ''), 'Student'),
    p.avatar_url,
    r.papers,
    round(r.avg_ratio * 100, 1)
  from ranked r
  join public.profiles p on p.id = r.user_id
  order by r.rnk, r.papers desc, r.user_id;
$$;

-- Every student's id is in it: the server's key only.
revoke all on function public.leaderboard_ranking(text, text, int) from public, anon, authenticated;
grant execute on function public.leaderboard_ranking(text, text, int) to service_role;
