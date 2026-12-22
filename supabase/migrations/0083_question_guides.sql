-- Step-by-step help for a question (src/components/question/GuidedHelp). The steps are written ahead of time and handed
-- out one at a time by /api/guide/[questionId], to a signed-in student who may read the question, so the whole of it is
-- never sent at once. Read only by the server (service role); students and visitors have no direct access.
create table if not exists public.question_guides (
  question_id uuid primary key references public.questions(id) on delete cascade,
  steps jsonb not null check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) > 0),
  updated_at timestamptz not null default now()
);

alter table public.question_guides enable row level security;
revoke all on public.question_guides from anon, authenticated;
grant select, insert, update, delete on public.question_guides to service_role;
