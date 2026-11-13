-- Who opened or downloaded which study resource (Admin > Resources), from which paper, and when.
--
-- The practice screen's Resources rail (src/components/exam/ResourcesRail.tsx) tells /api/resources/opened each time a
-- resource is opened or its PDF downloaded; the account is read from the session there, never from the browser. Admin >
-- Resources counts them per resource and lists them newest first.
--
-- Written and read only by the server (the service role): no policies, no grants.

create table if not exists public.resource_opens (
  id          bigint generated always as identity primary key,
  resource_id uuid not null references public.resources (id) on delete cascade,
  user_id     uuid references public.profiles (id) on delete set null,
  action      text not null check (action in ('open', 'download')),
  path        text check (path is null or (char_length(path) between 1 and 300 and left(path, 1) = '/')),
  at          timestamptz not null default now()
);

create index if not exists resource_opens_at_idx on public.resource_opens (at desc);
create index if not exists resource_opens_resource_idx on public.resource_opens (resource_id, at desc);
create index if not exists resource_opens_user_idx on public.resource_opens (user_id, at desc) where user_id is not null;

alter table public.resource_opens enable row level security;
revoke all on public.resource_opens from anon, authenticated;
