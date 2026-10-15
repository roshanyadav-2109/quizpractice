-- Who played which explanation video, and when.
--
-- A student's browser no longer receives an explanation's video link with the explanation: it asks /api/video for it
-- when the student presses Play, which needs a sign-in and the right to read the question (may_read_question), and is
-- noted here. So a video passed around outside the site can be traced to the accounts that played it.
--
-- Written and read only by the server (the service role): no policies, no grants.

create table if not exists public.video_plays (
  id          bigint generated always as identity primary key,
  user_id     uuid references public.profiles(id) on delete set null,
  solution_id uuid references public.solutions(id) on delete set null,
  question_id uuid references public.questions(id) on delete set null,
  played_at   timestamptz not null default now()
);

create index if not exists video_plays_user_idx on public.video_plays (user_id, played_at desc);
create index if not exists video_plays_solution_idx on public.video_plays (solution_id, played_at desc);

alter table public.video_plays enable row level security;
revoke all on public.video_plays from anon, authenticated;
