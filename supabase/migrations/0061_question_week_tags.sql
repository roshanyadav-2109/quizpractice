-- Week-wise PYQ: a course's weeks, and which week each question belongs to.
--
-- Three tables, linked by id:
--
--   course_weeks     one row per week of one subject: subject_id -> subjects,
--                    week_no 1 to 12, the topic the official course page gives,
--                    and the address of that page. Unique per subject and week.
--
--   question_weeks   one row per tagged question: question_id -> questions,
--                    course_week_id -> course_weeks, and who tagged it, when,
--                    and how (a person, or a suggestion the person accepted).
--                    One week per question.
--
-- The week is never a plain number on a question, and a question cannot be
-- tagged with a week of another subject: a trigger checks that the question's
-- paper belongs to the same subject as the week. Several pages read questions
-- with select *, so nothing is added to the questions table; only the Week-wise
-- PYQ section reads these two tables.

create table public.course_weeks (
  id           uuid primary key default gen_random_uuid(),
  subject_id   uuid not null references public.subjects(id) on delete cascade,
  week_no      smallint not null check (week_no between 1 and 12),
  topic        text not null check (length(btrim(topic)) between 1 and 300),
  source_url   text check (source_url is null or source_url ~ '^https://'),
  created_by   uuid references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  unique (subject_id, week_no)
);

create table public.question_weeks (
  question_id    uuid primary key references public.questions(id) on delete cascade,
  course_week_id uuid not null references public.course_weeks(id) on delete cascade,
  tag_source     text not null default 'manual' check (tag_source in ('manual', 'suggested')),
  tagged_by      uuid references public.profiles(id) on delete set null,
  tagged_at      timestamptz not null default now()
);

create index question_weeks_week_idx on public.question_weeks(course_week_id);

-- The subject of a question: its paper's subject (questions -> question_sets -> question_papers).
create or replace function public.question_subject(qid uuid)
returns uuid
language sql
stable
as $$
  select p.subject_id
  from public.questions q
  join public.question_sets s on s.id = q.set_id
  join public.question_papers p on p.id = s.paper_id
  where q.id = qid
$$;

create or replace function public.question_weeks_same_subject()
returns trigger
language plpgsql
as $$
begin
  if public.question_subject(new.question_id) is distinct from
     (select subject_id from public.course_weeks where id = new.course_week_id) then
    raise exception 'week_subject_mismatch'
      using errcode = 'P0001', hint = 'A question can only be tagged with a week of its own subject.';
  end if;
  return new;
end;
$$;

create trigger question_weeks_same_subject
  before insert or update of question_id, course_week_id on public.question_weeks
  for each row execute function public.question_weeks_same_subject();

alter table public.course_weeks enable row level security;
alter table public.question_weeks enable row level security;

-- The section is public: everyone reads the weeks and the tags.
create policy course_weeks_read on public.course_weeks for select using (true);
create policy question_weeks_read on public.question_weeks for select using (true);

-- Only staff write them; the tagger is recorded on each tag.
create policy course_weeks_write on public.course_weeks
  for all using (public.is_staff()) with check (public.is_staff());
create policy question_weeks_write on public.question_weeks
  for all using (public.is_staff()) with check (public.is_staff());

grant select on public.course_weeks, public.question_weeks to anon, authenticated;
grant insert, update, delete on public.course_weeks, public.question_weeks to authenticated;
