-- The courses that have past paper questions tagged to a week, with the weeks that have some: what the menu and the home page list under "Week-wise PYQ". One small result instead of reading every tag.
create or replace function public.pyq_week_list()
returns table (subject_id uuid, subject_name text, subject_slug text, week_no smallint)
language sql stable
as $$
  select distinct s.id, s.name, s.slug, cw.week_no
  from public.question_weeks qw
  join public.course_weeks cw on cw.id = qw.course_week_id
  join public.subjects s on s.id = cw.subject_id
  join public.questions q on q.id = qw.question_id
  join public.question_sets st on st.id = q.set_id
  join public.question_papers p on p.id = st.paper_id
  join public.exam_types et on et.id = p.exam_type_id
  where qw.status = 'confirmed' and q.status = 'published' and p.status = 'published' and et.slug <> 'weekwise-practice';
$$;
grant execute on function public.pyq_week_list() to anon, authenticated, service_role;
