-- OPPE practice: programming questions that run and are checked in the student's browser.
--
-- An OPPE paper is an ordinary paper (exam type 'oppe-1' or 'oppe-2') and each of its questions
-- an ordinary question of type 'programming', so papers go through open_set like every other
-- paper: the same caps, risk scan and content log. These tables hold only what a coding question
-- needs on top of that: how to run it, the test cases it is checked against, and the student's
-- code.
--
-- Nothing here is readable with the public key. Pages read these rows on the server and send
-- the browser only what it may see: visible tests in full, hidden tests as a SHA-256 digest of
-- the expected output (or, for SQL, of the expected rows), never the expected text itself.

-- OPPE 1 and OPPE 2 are each their own exam type, as Quiz 1 and Quiz 2 are, with their own pages.
-- Which one a paper is filed under is chosen per paper (the import, or the Exam picker on the
-- admin paper page). The older plain 'oppe' type is switched off, so it is neither shown nor
-- offered. They follow End Term; the exams after them move down (in that order, so no two share
-- a place on the way).
update public.exam_types set sort_order = 9 where slug = 'project';
update public.exam_types set sort_order = 8 where slug = 'diploma-qualifier';
update public.exam_types set sort_order = 7 where slug = 'gaa';
update public.exam_types set sort_order = 6, is_active = false where slug = 'oppe';
insert into public.exam_types (slug, name, description, default_duration_minutes, sort_order, is_active) values
  ('oppe-1', 'OPPE 1', 'First Online Proctored Programming Exam of the term.', 180, 4, true),
  ('oppe-2', 'OPPE 2', 'Second Online Proctored Programming Exam of the term.', 180, 5, true)
on conflict (slug) do nothing;

create table public.code_databases (
  key        text primary key,
  label      text not null,
  blurb      text,
  setup_sql  text not null,
  -- Tables and columns, for the schema panel beside a SQL question.
  tables     jsonb not null default '[]'::jsonb
);

create table public.code_specs (
  question_id   uuid primary key references public.questions(id) on delete cascade,
  -- The question's name, for the list beside the paper (the question text does not repeat it).
  title         text not null,
  -- python: stdin/stdout program or function; sql: a query; python-pg: Python with psycopg2
  -- talking to an in-browser Postgres; c: compiled by Clang in the browser; shell: a bash
  -- script, run in the browser; java: compiled and run on our server.
  language      text not null check (language in ('python', 'sql', 'python-pg', 'c', 'shell', 'java')),
  starter_code  text,
  -- Appended after the student's code for "write a function" questions: it reads the test's
  -- input, calls the function and prints what it returns.
  harness       text,
  -- The database a SQL or python-pg question runs against, unless a test brings its own.
  database_key  text references public.code_databases(key) on delete restrict,
  setup_sql     text,
  -- For SQL: the answer's row order is part of the answer only when the reference sorts.
  ordered       boolean not null default false,
  input_labels  text[],
  section       text,
  time_limit_ms int not null default 15000 check (time_limit_ms between 1000 and 60000)
);

create table public.code_tests (
  id            uuid primary key default gen_random_uuid(),
  question_id   uuid not null references public.questions(id) on delete cascade,
  position      int not null,
  hidden        boolean not null default false,
  stdin         text not null default '',
  -- Visible tests only. Hidden tests keep only the digest below; so do a few visible tests
  -- brought from the OPPE practice site, which never had the text.
  expected      text,
  expected_hash text not null check (expected_hash ~ '^[0-9a-f]{64}$'),
  -- A test may bring its own dataset (SQL), files in the working folder, or program arguments.
  setup_sql     text,
  files         jsonb,
  argv          text[],
  -- Files the program must write; their contents are judged after what it printed.
  output_files  text[],
  unique (question_id, position)
);

create index code_tests_question_idx on public.code_tests (question_id, position);

-- "Solve any N" sections of a paper (one row per section that has such a rule).
create table public.code_sections (
  set_id   uuid not null references public.question_sets(id) on delete cascade,
  name     text not null,
  position int not null default 0,
  best_of  int check (best_of > 0),
  note     text,
  primary key (set_id, name)
);

-- Every graded check of a student's code, kept so they can come back to it.
create table public.code_submissions (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  attempt_id  uuid references public.attempts(id) on delete cascade,
  code        text not null check (length(code) <= 200000),
  passed      int not null check (passed >= 0),
  total       int not null check (total >= 0 and passed <= total),
  created_at  timestamptz not null default now()
);

create index code_submissions_user_idx on public.code_submissions (user_id, question_id, created_at desc);

alter table public.code_databases   enable row level security;
alter table public.code_specs       enable row level security;
alter table public.code_tests       enable row level security;
alter table public.code_sections    enable row level security;
alter table public.code_submissions enable row level security;

revoke all on public.code_databases, public.code_specs, public.code_tests, public.code_sections
  from anon, authenticated;
revoke all on public.code_submissions from anon;

create policy code_submissions_own_read on public.code_submissions
  for select to authenticated using (user_id = auth.uid());

create policy code_submissions_own_insert on public.code_submissions
  for insert to authenticated with check (user_id = auth.uid());

grant select, insert on public.code_submissions to authenticated;
