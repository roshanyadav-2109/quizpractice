-- Share tracking: who shared which page, who arrived through each shared link, who of them signed in, and what they
-- went on to open.
--
-- Every press of a share button makes a link of its own, the page's address plus ?s=<code>. share_links records the
-- code with who shared it (their account when signed in, else the browser's random id) and how (the phone's share
-- sheet, a copied link, WhatsApp, Telegram, Discord). A visitor who opens such a link is remembered in their browser
-- for 30 days, and share_events records their arrival, the pages they go on to open, and their sign-in. Signing in
-- fills in their account on the events their browser sent before.
--
-- Both tables are written and read only by the server (the service role): no policies, no grants. What a browser
-- sends is checked by /api/share first; who is signed in is taken from the session there, never from the browser.

create table if not exists public.share_links (
  code          text primary key check (code ~ '^[A-Za-z0-9]{10}$'),
  sharer_id     uuid references public.profiles(id) on delete set null,
  sharer_device text check (sharer_device is null or char_length(sharer_device) <= 64),
  path          text not null check (char_length(path) between 1 and 300 and left(path, 1) = '/'),
  channel       text not null check (channel in ('native', 'copy', 'whatsapp', 'telegram', 'discord')),
  created_at    timestamptz not null default now()
);

create index if not exists share_links_created_idx on public.share_links (created_at desc);
create index if not exists share_links_sharer_idx on public.share_links (sharer_id, created_at desc);

-- No foreign key to share_links: a visit can land a moment before the link it came from is written.
create table if not exists public.share_events (
  id        bigint generated always as identity primary key,
  code      text not null check (code ~ '^[A-Za-z0-9]{10}$'),
  kind      text not null check (kind in ('arrive', 'view', 'signin')),
  device_id text check (device_id is null or char_length(device_id) <= 64),
  user_id   uuid references public.profiles(id) on delete set null,
  path      text check (path is null or (char_length(path) between 1 and 300 and left(path, 1) = '/')),
  at        timestamptz not null default now()
);

create index if not exists share_events_code_idx on public.share_events (code, at);
create index if not exists share_events_device_idx on public.share_events (device_id, at);
create index if not exists share_events_user_idx on public.share_events (user_id, at) where user_id is not null;

alter table public.share_links enable row level security;
alter table public.share_events enable row level security;
revoke all on public.share_links from anon, authenticated;
revoke all on public.share_events from anon, authenticated;
