-- Switches the admin can flip without a deploy. First: whether PYQ PDFs can be downloaded (Admin > PDF downloads).
-- Read and written by the server's service role only.
create table if not exists public.site_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.site_settings enable row level security;
revoke all on public.site_settings from anon, authenticated;

insert into public.site_settings (key, value) values ('pdf_downloads', 'true'::jsonb) on conflict (key) do nothing;
