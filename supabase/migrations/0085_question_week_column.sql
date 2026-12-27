-- A plain week number on every question, kept in step with question_weeks.
-- Only confirmed tags show here; suggested and rejected ones leave it empty.
alter table public.questions add column if not exists week smallint;

create or replace function public.sync_question_week()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  qid uuid;
  w smallint;
begin
  if tg_op = 'DELETE' then
    qid := old.question_id;
    w := null;
  else
    qid := new.question_id;
    select case when new.status = 'confirmed' then cw.week_no else null end
      into w
      from public.course_weeks cw
     where cw.id = new.course_week_id;
  end if;
  update public.questions set week = w where id = qid and week is distinct from w;
  return null;
end;
$$;

drop trigger if exists question_weeks_sync_week on public.question_weeks;
create trigger question_weeks_sync_week
  after insert or update or delete on public.question_weeks
  for each row execute function public.sync_question_week();

update public.questions q
   set week = cw.week_no
  from public.question_weeks qw
  join public.course_weeks cw on cw.id = qw.course_week_id
 where qw.question_id = q.id and qw.status = 'confirmed' and q.week is distinct from cw.week_no;

create index if not exists questions_week_idx on public.questions (week) where week is not null;
