-- Study resources (Admin > Resources): PDFs attached to a subject, for one exam (Qualifier, Quiz 1, End Term ...) or
-- for every exam of the subject. The practice screen lists them in its left rail: a paper shows its subject's
-- resources for its own exam and those for every exam; a week-wise paper shows all of its subject's resources.
-- A resource is either an uploaded PDF (kept on the server's disk, served by /api/resources/<id>) or a link.
-- Read and written by the server's service role only.

create table if not exists public.resources (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects (id) on delete cascade,
  exam_type_id uuid references public.exam_types (id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 200),
  file_name text,
  file_bytes bigint,
  url text check (url is null or url ~ '^https://'),
  -- What a link is, when its address does not say (a PDF kept on Google Drive): pdf, sheet, colab, drive or file.
  kind text check (kind is null or kind in ('pdf', 'sheet', 'colab', 'drive', 'file')),
  sort_order int not null default 0,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check ((file_name is null) <> (url is null))
);

create index if not exists resources_subject_idx on public.resources (subject_id, exam_type_id);

alter table public.resources enable row level security;
revoke all on public.resources from anon, authenticated;
