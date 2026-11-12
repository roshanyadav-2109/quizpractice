-- Live feed of this site's sign-ins to the Unknown IITians users sheet (docs/sheet-sync/README.md).
-- Each new account, each login and each profile change posts that one person to the sheet's
-- webhook (address and secret in sheet_hook, private). With sheet_hook empty nothing is sent.
-- Every trigger swallows its own errors: a sign-in is never refused because the sheet was unreachable.
create extension if not exists pg_net with schema extensions;

create table if not exists public.sheet_hook (
  id     int primary key default 1 check (id = 1),
  url    text not null,
  secret text not null
);
alter table public.sheet_hook enable row level security;
revoke all on public.sheet_hook from anon, authenticated;

create or replace function public.sheet_user_payload(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'email', lower(btrim(u.email)),
    'name', coalesce(p.display_name, nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), nullif(btrim(u.raw_user_meta_data ->> 'name'), '')),
    'phone', null::text,
    'created_at', u.created_at, 'last_login', u.last_sign_in_at,
    'provider', u.raw_app_meta_data ->> 'provider', 'role', p.role::text)
    -- Where the account came from and how much it has used the site: the export's own definition (sheet_quizspace_stats).
    || coalesce((select to_jsonb(st) - 'user_id' from public.sheet_quizspace_stats(array[p_id]) st), '{}'::jsonb)
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = p_id and u.email is not null;
$$;
revoke all on function public.sheet_user_payload(uuid) from public, anon, authenticated;

create or replace function public.sheet_post(p_body jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare h record;
begin
  select url, secret into h from public.sheet_hook where id = 1;
  if h.url is null then return; end if;
  perform net.http_post(
    url := h.url,
    body := p_body || jsonb_build_object('secret', h.secret),
    headers := jsonb_build_object('Content-Type', 'application/json'),
    timeout_milliseconds := 30000);
exception when others then
  null;
end;
$$;
revoke all on function public.sheet_post(jsonb) from public, anon, authenticated;

create or replace function public.sheet_notify_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare uid uuid; payload jsonb;
begin
  uid := case tg_table_name when 'users' then new.id else new.id end;
  if uid is null then return new; end if;
  payload := public.sheet_user_payload(uid);
  if payload is not null then
    perform public.sheet_post(jsonb_build_object('site', 'quizspace', 'users', jsonb_build_array(payload)));
  end if;
  return new;
exception when others then
  return new;
end;
$$;
revoke all on function public.sheet_notify_user() from public, anon, authenticated;

drop trigger if exists sheet_notify_user_insert on auth.users;
create trigger sheet_notify_user_insert
  after insert on auth.users
  for each row execute function public.sheet_notify_user();

drop trigger if exists sheet_notify_user_login on auth.users;
create trigger sheet_notify_user_login
  after update of last_sign_in_at on auth.users
  for each row when (new.last_sign_in_at is distinct from old.last_sign_in_at)
  execute function public.sheet_notify_user();

drop trigger if exists sheet_notify_profile on public.profiles;
create trigger sheet_notify_profile
  after insert or update of display_name, role on public.profiles
  for each row execute function public.sheet_notify_user();

-- A new account's source is written a moment after the account (src/lib/source/record.ts): post the person again so
-- the sheet has it at once, and, for a shared link, the student who shared it, whose "Brought in" has just grown.
create or replace function public.sheet_notify_source()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare payload jsonb; sharer uuid;
begin
  payload := public.sheet_user_payload(new.user_id);
  if payload is not null then
    perform public.sheet_post(jsonb_build_object('site', 'quizspace', 'users', jsonb_build_array(payload)));
  end if;
  if new.kind = 'share' then
    sharer := public.share_sharer(new.value);
    if sharer is not null and sharer <> new.user_id then
      payload := public.sheet_user_payload(sharer);
      if payload is not null then
        perform public.sheet_post(jsonb_build_object('site', 'quizspace', 'users', jsonb_build_array(payload)));
      end if;
    end if;
  end if;
  return new;
exception when others then
  return new;
end;
$$;
revoke all on function public.sheet_notify_source() from public, anon, authenticated;

drop trigger if exists sheet_notify_source on public.signup_sources;
create trigger sheet_notify_source
  after insert on public.signup_sources
  for each row execute function public.sheet_notify_source();

-- Nightly push (added 2026-11-12). The sheet's own nightly pull read Quiz Space from the old cloud project, which no
-- longer exists, so live events that failed were never repaired. Every account is now pushed in 8 parts, one a minute,
-- at 20:50-20:57 UTC (02:20-02:27 IST, before the sheet's ~3 am rebuild of "all unique"). One part per call because the
-- sheet times out on everything at once. Run by hand: select public.sheet_push_snapshot(<0..7>, 8);
create or replace function public.sheet_push_snapshot(p_part int, p_parts int default 8)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare h record; chunk jsonb;
begin
  select url, secret into h from public.sheet_hook where id = 1;
  if h.url is null or p_part < 0 or p_part >= p_parts then return 0; end if;
  select jsonb_agg(p) into chunk from (
    select public.sheet_user_payload(u.id) p from auth.users u
    where u.email is not null and abs(hashtext(u.id::text)) % p_parts = p_part) s where p is not null;
  if chunk is null then return 0; end if;
  perform net.http_post(
    url := h.url,
    body := jsonb_build_object('site', 'quizspace', 'bulk', true, 'users', chunk, 'secret', h.secret),
    headers := jsonb_build_object('Content-Type', 'application/json'),
    timeout_milliseconds := 180000);
  return jsonb_array_length(chunk);
end;
$$;
revoke all on function public.sheet_push_snapshot(int, int) from public, anon, authenticated;
-- select cron.schedule('sheet-push-snapshot', '50-57 20 * * *', $c$select public.sheet_push_snapshot(extract(minute from now())::int - 50, 8)$c$);
