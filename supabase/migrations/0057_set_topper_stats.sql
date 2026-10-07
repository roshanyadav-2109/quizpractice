-- =============================================================================
-- 0057_set_topper_stats.sql — the topper of a paper, for the result page
--
-- The result page sets a student beside the topper and the average: score,
-- accuracy and time. set_peer_stats (0019) gives the average score and time;
-- this adds the topper's score, accuracy and time, and the average accuracy.
-- Figures only, never who: no user id leaves the function.
-- =============================================================================

create or replace function public.set_topper_stats(target_set uuid)
returns table (
  topper_percentage       numeric,
  topper_accuracy         numeric,
  topper_duration_seconds integer,
  avg_accuracy            numeric
)
language sql
stable
security definer
set search_path = public
as $$
  with submitted as (
    select a.id, a.score / a.max_score * 100 as percentage, a.duration_seconds
    from public.attempts a
    where a.set_id = target_set
      and a.submitted_at is not null
      and a.max_score > 0
  ),
  -- Accuracy: right answers out of the answers given (blanks and written answers left out).
  accuracy as (
    select s.id,
           100.0 * count(*) filter (where aa.is_correct)
             / nullif(count(*) filter (where aa.response is not null and aa.is_correct is not null), 0) as accuracy
    from submitted s
    join public.attempt_answers aa on aa.attempt_id = s.id
    group by s.id
  ),
  topper as (
    select s.percentage, s.duration_seconds, ac.accuracy
    from submitted s
    left join accuracy ac on ac.id = s.id
    order by s.percentage desc, s.duration_seconds asc nulls last
    limit 1
  )
  select round(t.percentage, 1),
         round(t.accuracy, 1),
         t.duration_seconds,
         (select round(avg(accuracy), 1) from accuracy)
  from topper t
$$;

revoke all on function public.set_topper_stats(uuid) from public, anon;
grant execute on function public.set_topper_stats(uuid) to authenticated;
