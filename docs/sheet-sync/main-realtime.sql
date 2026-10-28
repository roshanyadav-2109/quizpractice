-- Live feed of this site's sign-ins to the Unknown IITians users sheet (docs/sheet-sync/README.md).
-- Each new account, each login and each profile change posts that one person to the sheet's
-- webhook (address and secret in sheet_hook, private). With sheet_hook empty nothing is sent.
-- Every trigger swallows its own errors: a sign-in is never refused because the sheet was unreachable.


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
    'name', coalesce(coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(p.student_name), '')), nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), nullif(btrim(u.raw_user_meta_data ->> 'name'), '')),
    'phone', nullif(btrim(concat_ws(' ', nullif(btrim(p.dial_code), ''), nullif(btrim(p.phone), ''))), ''),
    'created_at', u.created_at, 'last_login', u.last_sign_in_at,
    'provider', u.raw_app_meta_data ->> 'provider', 'role', p.role::text)
    -- Where the account came from, whom it brought, what it bought: the export's own definition (sheet_main_stats).
    || coalesce((select to_jsonb(st) - 'user_id' from public.sheet_main_stats(array[p_id]) st), '{}'::jsonb)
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
    perform public.sheet_post(jsonb_build_object('site', 'main', 'users', jsonb_build_array(payload)));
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
  after insert or update of full_name, student_name, phone, dial_code, role on public.profiles
  for each row execute function public.sheet_notify_user();

create or replace function public.sheet_notify_group()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.sheet_post(jsonb_build_object('groups', jsonb_build_array(
    jsonb_build_object('email', new.email_normalized, 'group_email', new.group_email, 'status', new.status))));
  return new;
exception when others then
  return new;
end;
$$;
revoke all on function public.sheet_notify_group() from public, anon, authenticated;

drop trigger if exists sheet_notify_group on public.promotional_group_members;
create trigger sheet_notify_group
  after insert or update of status, group_email on public.promotional_group_members
  for each row execute function public.sheet_notify_group();

-- One person posted again: after their source is kept (and their sharer, whose "Brought in" has grown), and after a
-- checkout starts, is paid or fails (what they bought, what they started paying for).
create or replace function public.sheet_post_person(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare payload jsonb;
begin
  if p_user is null then return; end if;
  payload := public.sheet_user_payload(p_user);
  if payload is not null then
    perform public.sheet_post(jsonb_build_object('site', 'main', 'users', jsonb_build_array(payload)));
  end if;
exception when others then
  null;
end;
$$;
revoke all on function public.sheet_post_person(uuid) from public, anon, authenticated;

create or replace function public.sheet_notify_source()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare sharer uuid;
begin
  perform public.sheet_post_person(new.user_id);
  if new.share_id is not null then
    select sh.sharer_user_id into sharer from public.shares sh where sh.id = new.share_id;
    if sharer is not null and sharer <> new.user_id then
      perform public.sheet_post_person(sharer);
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

create or replace function public.sheet_notify_enrollment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.sheet_post_person(new.user_id);
  return new;
exception when others then
  return new;
end;
$$;
revoke all on function public.sheet_notify_enrollment() from public, anon, authenticated;

drop trigger if exists sheet_notify_enrollment on public.enrollments;
create trigger sheet_notify_enrollment
  after insert or update of status on public.enrollments
  for each row execute function public.sheet_notify_enrollment();
