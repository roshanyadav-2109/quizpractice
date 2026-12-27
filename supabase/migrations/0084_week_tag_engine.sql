-- Week-wise PYQ, the tagging engine (follows 0061).
--
-- 1. A tag now says how sure it is and whether anyone has confirmed it. The public section shows only confirmed tags; a
--    suggestion (from the exam, a duplicate, the text or a picture read) stays with staff until it is confirmed.
-- 2. Every question published from now on joins a queue (week_tag_queue), so a new past paper is tagged without anyone
--    remembering to do it. The queue is read and worked only by the server (service role).
--
-- Practice questions written for the Week-wise section and the OPPE questions are left out: the first are tagged by their
-- importer, the second belong to other sections.

alter table public.question_weeks
  add column if not exists confidence smallint check (confidence between 0 and 100),
  add column if not exists status text not null default 'confirmed' check (status in ('suggested', 'confirmed', 'rejected'));

alter table public.question_weeks drop constraint if exists question_weeks_tag_source_check;
alter table public.question_weeks add constraint question_weeks_tag_source_check
  check (tag_source in ('manual', 'suggested', 'auto', 'inherited', 'ai', 'exam-prior'));

create index if not exists question_weeks_status_idx on public.question_weeks(status);

drop policy if exists question_weeks_read on public.question_weeks;
create policy question_weeks_read on public.question_weeks
  for select using (status = 'confirmed' or public.is_staff());

create table if not exists public.week_tag_queue (
  question_id uuid primary key references public.questions(id) on delete cascade,
  queued_at   timestamptz not null default now(),
  state       text not null default 'pending' check (state in ('pending', 'needs-picture', 'done', 'skipped')),
  note        text
);
create index if not exists week_tag_queue_state_idx on public.week_tag_queue(state);

alter table public.week_tag_queue enable row level security;
revoke all on public.week_tag_queue from anon, authenticated;
grant select, insert, update, delete on public.week_tag_queue to service_role;

-- Whether a question belongs in the Week-wise PYQ tagging: its subject has official weeks, and it is not a practice or OPPE question.
create or replace function public.wants_week_tag(qid uuid)
returns boolean
language sql
stable
as $$
  select exists (select 1 from public.course_weeks cw where cw.subject_id = public.question_subject(qid))
     and not exists (
       select 1
       from public.questions q
       join public.question_sets s on s.id = q.set_id
       join public.question_papers p on p.id = s.paper_id
       join public.exam_types et on et.id = p.exam_type_id
       where q.id = qid and (et.slug = 'weekwise-practice' or et.slug like 'oppe%'))
$$;

create or replace function public.queue_week_tag()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    if public.wants_week_tag(new.id)
       and not exists (select 1 from public.question_weeks qw where qw.question_id = new.id) then
      insert into public.week_tag_queue (question_id) values (new.id) on conflict do nothing;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists questions_queue_week_tag on public.questions;
create trigger questions_queue_week_tag
  after insert or update of status on public.questions
  for each row execute function public.queue_week_tag();

-- The backlog: every question already published that wants a week and has none.
insert into public.week_tag_queue (question_id)
select q.id
from public.questions q
where q.status = 'published'
  and public.wants_week_tag(q.id)
  and not exists (select 1 from public.question_weeks qw where qw.question_id = q.id)
on conflict do nothing;
