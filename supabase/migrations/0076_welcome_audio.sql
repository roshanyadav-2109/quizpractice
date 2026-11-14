-- A single public, admin-controlled welcome sound.  The browser only receives
-- the small playback configuration; no player controls are exposed to users.
create table if not exists public.site_audio_settings (
  id         integer primary key default 1 check (id = 1),
  video_id   text not null default 'qWH6AYyzQJE' check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  duration   integer not null default 10 check (duration between 1 and 600),
  enabled    boolean not null default false,
  starts_at  timestamptz,
  ends_at    timestamptz,
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);

insert into public.site_audio_settings (id)
values (1)
on conflict (id) do nothing;

update public.site_audio_settings set duration = 10 where id = 1;

alter table public.site_audio_settings enable row level security;

create policy site_audio_settings_public_read on public.site_audio_settings
  for select using (true);

create policy site_audio_settings_admin_write on public.site_audio_settings
  for update using (public.is_admin()) with check (public.is_admin());

revoke all on public.site_audio_settings from anon, authenticated;
grant select on public.site_audio_settings to anon, authenticated;
grant update on public.site_audio_settings to authenticated;
