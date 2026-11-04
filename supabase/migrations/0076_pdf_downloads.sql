-- PYQ paper PDFs (src/app/api/pdf/[setId]/route.ts): every download, so the admin can see who downloaded which
-- paper, how many times and when (Admin > PDF downloads). A download also counts as opening the paper (open_set),
-- so the daily paper limits and the scraper checks cover PDFs too.
--
-- The email is kept as it was at the time: the PDF's footer prints it (partly hidden), so the row says exactly
-- whose copy a leaked file is. Read and written by the server's service role only; nobody else sees the table.

create table if not exists public.pdf_downloads (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  set_id uuid not null references public.question_sets (id) on delete cascade,
  email text,
  ip text,
  user_agent text,
  created_at timestamptz not null default now()
);

create index if not exists pdf_downloads_created_idx on public.pdf_downloads (created_at desc);
create index if not exists pdf_downloads_user_idx on public.pdf_downloads (user_id, created_at desc);
create index if not exists pdf_downloads_set_idx on public.pdf_downloads (set_id, created_at desc);

alter table public.pdf_downloads enable row level security;
revoke all on public.pdf_downloads from anon, authenticated;
