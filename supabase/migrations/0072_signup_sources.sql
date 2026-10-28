-- Where each new account came from, decided once, when it is made.
--
-- The browser keeps the first visit in a cookie (src/lib/source/touch.ts): its landing page, how it came (the referring
-- site), and the first explicit source, a tag on the owner's link (?ref=whatsapp) or a student's shared link (?s=<code>,
-- share tracking, migration 0058). The sign-in step that makes the account reads it and writes one row here
-- (src/lib/source/record.ts); an account made before this existed has no row, and a row is never changed.
--
-- Who brought whom is worked out from these rows (share_credits): the same answer for the new account's "Source" and
-- the sharer's "Brought in" in the users sheet (docs/sheet-sync), so the two always agree.
--
-- Written and read only by the server (the service role): no policies, no grants.

create table if not exists public.signup_sources (
  user_id        uuid primary key references auth.users(id) on delete cascade,
  -- ref: the owner's tag; share: a student's shared link (value is its code); auto: the referring site of the first
  -- visit (google, youtube, "no referrer"…); none: the browser kept nothing (cookies off).
  kind           text not null check (kind in ('ref', 'share', 'auto', 'none')),
  value          text check (value is null or length(value) <= 80),
  landing        text check (landing is null or length(landing) <= 200),
  -- The browser's clock: when its first visit was, and when the explicit source (or that visit) came.
  first_visit_at timestamptz,
  touched_at     timestamptz,
  recorded_at    timestamptz not null default now()
);

create index if not exists signup_sources_value_idx on public.signup_sources (kind, value);

alter table public.signup_sources enable row level security;
revoke all on public.signup_sources from anon, authenticated;

-- The student a shared link belongs to: the account that shared it, or, for a link shared while signed out, the one
-- account that browser has been signed in to. None when the code is unknown, or the browser has been used by several
-- accounts (an internet café's), or by none yet.
create or replace function public.share_sharer(p_code text)
returns uuid
language sql
stable
set search_path = ''
as $$
  select coalesce(
    l.sharer_id,
    (select case when count(distinct d.user_id) = 1 then min(d.user_id::text)::uuid end
     from public.device_sightings d
     where l.sharer_device is not null and d.fingerprint = 'd:' || l.sharer_device)
  )
  from public.share_links l
  where l.code = p_code;
$$;

-- Every account a student brought: made through their shared link, never their own.
create or replace function public.share_credits()
returns table (user_id uuid, sharer_id uuid)
language sql
stable
set search_path = ''
as $$
  select s.user_id, x.sharer
  from public.signup_sources s
  cross join lateral (select public.share_sharer(s.value) as sharer) x
  where s.kind = 'share' and x.sharer is not null and x.sharer <> s.user_id;
$$;

-- An account's source as the users sheet writes it.
create or replace function public.signup_source_text(p_user uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select case s.kind
    when 'ref' then s.value
    when 'auto' then s.value
    when 'none' then 'not recorded'
    else (
      select case
               when l.code is null then 'shared link (code not on record)'
               else case
                      when x.sharer is null then 'shared by a student who was not signed in'
                      when x.sharer = s.user_id then 'own shared link'
                      else 'shared by ' || coalesce(nullif(btrim(p.display_name), ''), 'a student') || coalesce(' (' || p.email || ')', '')
                    end
                    || ' · '
                    || case l.channel
                         when 'whatsapp' then 'WhatsApp'
                         when 'telegram' then 'Telegram'
                         when 'discord' then 'Discord'
                         when 'copy' then 'copied link'
                         when 'native' then 'share menu'
                         else 'link'
                       end
             end
      from (select public.share_sharer(s.value) as sharer) x
      left join public.share_links l on l.code = s.value
      left join public.profiles p on p.id = x.sharer
    )
  end
  from public.signup_sources s
  where s.user_id = p_user;
$$;

revoke all on function public.share_sharer(text) from public, anon, authenticated;
revoke all on function public.share_credits() from public, anon, authenticated;
revoke all on function public.signup_source_text(uuid) from public, anon, authenticated;
grant execute on function public.share_sharer(text) to service_role;
grant execute on function public.share_credits() to service_role;
grant execute on function public.signup_source_text(uuid) to service_role;
