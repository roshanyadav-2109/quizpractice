-- =============================================================================
-- 0056_shared_courses.sql — one course, listed in every branch that takes it
--
-- The official course list (course codes per branch) shows the same course in
-- more than one branch: Management's Foundation shares Maths I, Statistics I,
-- Computational Thinking and English I with Data Science (BSMA1001, BSMA1002,
-- BSCS1001, BSHS1001); Aeronautics shares English I and II, Maths for
-- Electronics I and II, Intro to C and ESTC with Electronic Systems (HS1101 =
-- BSHS1101 and so on); Electronic Systems' Python Programming is Data Science's
-- Programming in Python (CS1002 = BSCS1002); Machine Learning Foundations and
-- Managerial Economics are in Aeronautics too; Strategies for Professional
-- Growth is in all three of DS, ES and Management.
--
-- Until now a subject had one level, so a shared course was copied per branch
-- (ast-english-1 mirrored es-english-1) and its papers were split. Now:
--   1. subject_levels lists a subject in further levels, of other branches too.
--      The subject's own level_id stays its home (its breadcrumb and branch).
--   2. Each copy is merged into the course it copies: its papers move over,
--      except those already there (same exam and sitting, most questions the
--      same), which are archived; the copy is retired. Its old URLs redirect
--      (next.config.ts).
--   3. Electronic Systems and Data Science subjects move to the level the
--      official list gives them.
-- =============================================================================

create table if not exists public.subject_levels (
  subject_id uuid not null references public.subjects (id) on delete cascade,
  level_id   uuid not null references public.levels (id) on delete cascade,
  sort_order int  not null default 100,
  primary key (subject_id, level_id)
);
create index if not exists subject_levels_level on public.subject_levels (level_id);

alter table public.subject_levels enable row level security;
drop policy if exists subject_levels_read on public.subject_levels;
create policy subject_levels_read on public.subject_levels for select using (true);
drop policy if exists subject_levels_write on public.subject_levels;
create policy subject_levels_write on public.subject_levels
  for all using (public.is_staff()) with check (public.is_staff());
grant select on public.subject_levels to anon, authenticated;
grant select, insert, update, delete on public.subject_levels to authenticated;

-- A level by branch and level slug.
create or replace function pg_temp.lvl(program_slug text, level_slug text) returns uuid language sql as $$
  select l.id from public.levels l join public.programs p on p.id = l.program_id
  where p.slug = program_slug and l.slug = level_slug
$$;

-- ---------------------------------------------------------------------------
-- 1. Levels as the official course list gives them.
-- ---------------------------------------------------------------------------
update public.subjects set level_id = pg_temp.lvl('es', 'diploma')
  where slug in ('signals-systems', 'etm');
update public.subjects set level_id = pg_temp.lvl('es', 'bs')
  where slug in ('es-math-2', 'control-engineering', 'epd');
update public.subjects set level_id = pg_temp.lvl('ds', 'bs')
  where slug in ('programming-in-c', 'operating-systems');
update public.subjects set level_id = pg_temp.lvl('ds', 'diploma-data-science')
  where slug = 'dl-genai';

-- ---------------------------------------------------------------------------
-- 2. Copies merged into the course they copy.
-- ---------------------------------------------------------------------------
-- An ES Qualifier paper (6 Aug 2023, C programming) was filed under Data Science's Programming in C.
update public.question_papers set subject_id = (select id from public.subjects where slug = 'es-c-programming')
  where id = '5edadeec-9aa8-4f87-b522-95e65e52bb96';

-- Papers the course did not have yet: they move.
update public.question_papers p set subject_id = real.id
  from (values
    ('3539fe07-5e78-4daf-8691-e6cdeedd8996'::uuid, 'estc'),
    ('adff34a1-4166-4e56-8e47-be7c7b986a85', 'estc'),
    ('9b100d2b-c629-4fd3-8bd1-2e9c044087de', 'estc'),
    ('f1017427-feb0-4687-a706-b7612ac365bf', 'es-math-1'),
    ('eebbcfe0-3dd4-48e6-93b0-d5d161b0aff5', 'es-c-programming'),
    ('20d929d9-5d36-4899-a503-0dc88c1a0acc', 'python'),
    ('c53e03e8-d7d7-4e15-91c2-bf86ab7a1cb6', 'python'),
    ('568b94b4-660d-4375-b9ab-e33167385a6c', 'python'),
    ('127f3ea4-e37c-4826-bca2-22a5af0361ef', 'python')
  ) as v(paper_id, real_slug)
  join public.subjects real on real.slug = v.real_slug
  where p.id = v.paper_id;

-- Papers the course already had (the same sitting, 88 to 100 per cent the same questions): archived, not deleted.
update public.question_papers set status = 'archived'
  where id in ('c7a5ae6a-6df3-494c-b9b8-a4bf698fd815', '0aae54b9-4bad-4f3b-bc4a-ff1be40ff09f',
               'fea06c3d-2880-437c-b664-d25e859029e2', 'f54a3216-9ad7-4824-b38a-9bb6696bac51');

-- The copies are retired (their old URLs redirect to the course).
update public.subjects set is_active = false
  where slug in ('ast-english-1', 'ast-estc', 'ast-math-1', 'ast-c-programming', 'mds-english-1', 'es-python');

-- ---------------------------------------------------------------------------
-- 3. Each shared course listed in the other branches that take it.
-- ---------------------------------------------------------------------------
insert into public.subject_levels (subject_id, level_id, sort_order)
select s.id, pg_temp.lvl(v.program_slug, v.level_slug), v.sort_order
from (values
  -- Management Foundation: the Data Science foundation courses it shares.
  ('maths-1',              'mds', 'foundation', 1),
  ('statistics-1',         'mds', 'foundation', 2),
  ('computational-thinking','mds','foundation', 3),
  ('english-1',            'mds', 'foundation', 4),
  -- Aeronautics: the Electronic Systems courses it shares, and two Data Science ones.
  ('es-english-1',         'ast', 'foundation', 1),
  ('es-math-1',            'ast', 'foundation', 2),
  ('es-c-programming',     'ast', 'foundation', 3),
  ('estc',                 'ast', 'foundation', 4),
  ('es-math-2',            'ast', 'foundation', 6),
  ('signals-systems',      'ast', 'diploma', 5),
  ('mlf',                  'ast', 'diploma', 8),
  ('managerial-economics', 'ast', 'bs', 9),
  -- Electronic Systems Diploma: Python Programming is Data Science's Programming in Python.
  ('python',               'es',  'diploma', 3),
  -- Strategies for Professional Growth, in ES and Management at BS level.
  ('spg',                  'es',  'bs', 5),
  ('spg',                  'mds', 'bs', 1)
) as v(slug, program_slug, level_slug, sort_order)
join public.subjects s on s.slug = v.slug
on conflict (subject_id, level_id) do update set sort_order = excluded.sort_order;
