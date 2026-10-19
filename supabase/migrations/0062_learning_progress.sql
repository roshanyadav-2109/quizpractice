-- Where a student got to in learning mode, so coming back continues from there.
--
-- One row per student and question set: the answers given so far, the questions marked for review, the questions already
-- checked against the key, and the question the student was on. It is saved as they work and removed when they start fresh.
-- Only the student can read or write their own row.

create table if not exists public.learning_progress (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  set_id     uuid not null references public.question_sets(id) on delete cascade,
  responses  jsonb not null default '{}'::jsonb,
  marked     jsonb not null default '[]'::jsonb,
  checked    jsonb not null default '[]'::jsonb,
  position   integer,
  updated_at timestamptz not null default now(),
  primary key (user_id, set_id)
);

create index if not exists learning_progress_user_idx on public.learning_progress (user_id, updated_at desc);

alter table public.learning_progress enable row level security;

create policy learning_progress_select on public.learning_progress
  for select using (user_id = auth.uid());
create policy learning_progress_insert on public.learning_progress
  for insert with check (user_id = auth.uid());
create policy learning_progress_update on public.learning_progress
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy learning_progress_delete on public.learning_progress
  for delete using (user_id = auth.uid());

revoke all on public.learning_progress from anon;
grant select, insert, update, delete on public.learning_progress to authenticated;
