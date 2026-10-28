-- Read-only export of this site's accounts for the Unknown IITians users sheet
-- (see docs/sheet-sync/README.md). Locked by a secret token: the function refuses
-- any call whose token's SHA-256 is not in sheet_export_key. It returns emails, names, phone numbers, dates, where
-- each account came from, whom it brought, and what it paid for or started paying for — nothing else — and changes nothing.

create table if not exists public.sheet_export_key (
  token_hash text primary key,
  created_at timestamptz not null default now()
);
alter table public.sheet_export_key enable row level security;
revoke all on public.sheet_export_key from anon, authenticated;

create or replace function public.sheet_check_token(p_token text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_token is not null and exists (
    select 1 from public.sheet_export_key
    where token_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex'));
$$;
revoke all on function public.sheet_check_token(text) from public, anon, authenticated;

-- When the main site started recording where new accounts come from (the Worker's ui_src cookie and
-- claim_signup_source, main repo supabase/migrations/20261029030000_signup_sources.sql). An account made after this with no
-- row is "not recorded" (the browser kept nothing, or it signed in elsewhere first); one made before it has no source.
create or replace function public.signup_sources_started()
returns timestamptz
language sql
immutable
as $$ select timestamptz '2026-10-28T20:25:00Z' $$;

-- An account's source as the users sheet writes it.
create or replace function public.signup_source_text(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when s.user_id is null then
      case when u.created_at >= public.signup_sources_started() then 'not recorded' end
    when s.kind = 'share' then
      case
        when sh.id is null then 'shared link (no longer on record)'
        when sh.sharer_user_id is null then 'shared by a visitor who was not signed in'
        when sh.sharer_user_id = s.user_id then 'own shared link'
        else 'shared by ' || coalesce(nullif(btrim(coalesce(nullif(btrim(p.full_name), ''), p.student_name)), ''), 'a student')
             || coalesce(' (' || coalesce(nullif(btrim(p.email), ''), au.email) || ')', '')
      end
      || coalesce(' · ' || case sh.channel
                             when 'whatsapp' then 'WhatsApp'
                             when 'telegram' then 'Telegram'
                             when 'copy' then 'copied link'
                             when 'webshare' then 'share menu'
                             when 'x' then 'X'
                             else sh.channel
                           end, '')
    else s.value
  end
  from auth.users u
  left join public.signup_sources s on s.user_id = u.id
  left join public.shares sh on sh.id = s.share_id
  left join public.profiles p on p.id = sh.sharer_user_id
  left join auth.users au on au.id = sh.sharer_user_id
  where u.id = p_user;
$$;
revoke all on function public.signup_source_text(uuid) from public, anon, authenticated;

-- What the sheet shows about each person beyond the account itself, for a list of accounts at once. One definition, used
-- by the live feed (sheet_user_payload) and the nightly export (sheet_export), so the two agree:
--   source, landing    where the account came from, and the first page its browser opened
--   brought_in         accounts made through this person's shared links (never their own)
--   bought             what they paid for (each successful payment's batch and courses), and paid_total, the amounts
--                      actually paid after any discount
--   started_paying     the latest checkout they started and never finished: no successful payment of theirs since, and
--                      no enrolment in that course; with "(+N more)" when there are others, and started_paying_on, when
create or replace function public.sheet_main_stats(p_users uuid[])
returns table (user_id uuid, source text, landing text, brought_in int, bought text, paid_total numeric,
               started_paying text, started_paying_on timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with people as (
    select distinct unnest(p_users) as pid
  ),
  credits as (
    select sh.sharer_user_id as pid, count(*)::int as n
    from public.signup_sources s
    join public.shares sh on sh.id = s.share_id
    where s.kind = 'share' and sh.sharer_user_id = any (p_users) and s.user_id <> sh.sharer_user_id
    group by 1
  ),
  paid as (
    select pm.user_id as pid,
           string_agg(distinct coalesce(nullif(btrim(pm.batch), ''), 'Course') || coalesce(': ' || nullif(btrim(pm.courses), ''), ''), '; ') as label,
           sum(coalesce(pm.net_amount, pm.amount, 0)) as total
    from public.payments pm
    where pm.status = 'success' and pm.user_id = any (p_users)
    group by 1
  ),
  open_checkouts as (
    select e.user_id as pid, e.created_at, e.amount, c.title
    from public.enrollments e
    left join public.courses c on c.id = e.course_id
    where e.user_id = any (p_users) and e.status in ('pending', 'failed')
      and not exists (
        select 1 from public.payments pm
        where pm.user_id = e.user_id and pm.status = 'success' and pm.created_at >= e.created_at)
      and not exists (
        select 1 from public.enrollments s
        where s.user_id = e.user_id and s.course_id = e.course_id and s.status in ('success', 'active'))
  ),
  started as (
    select o.pid,
           (array_agg(coalesce(nullif(btrim(o.title), ''), 'a course')
                      || coalesce(' · ₹' || to_char(o.amount, 'FM999999990.##'), '')
                      order by o.created_at desc))[1]
           || case when count(*) > 1 then ' (+' || (count(*) - 1) || ' more)' else '' end as label,
           max(o.created_at) as at
    from open_checkouts o
    group by o.pid
  )
  select pe.pid, public.signup_source_text(pe.pid), ss.landing, coalesce(cr.n, 0), pd.label, pd.total, st.label, st.at
  from people pe
  left join public.signup_sources ss on ss.user_id = pe.pid
  left join credits cr on cr.pid = pe.pid
  left join paid pd on pd.pid = pe.pid
  left join started st on st.pid = pe.pid;
$$;
revoke all on function public.sheet_main_stats(uuid[]) from public, anon, authenticated;

-- The export's columns changed, so it is made again: drop and create, in one transaction, so the nightly sync never finds
-- it missing. A page is at most 1000 accounts, the data API's own limit, so each call stays inside the anonymous role's
-- 3-second limit.
drop function if exists public.sheet_export(text, uuid, int);
create function public.sheet_export(p_token text, p_after uuid default null, p_limit int default 1000)
returns table (id uuid, email text, name text, phone text, created_at timestamptz,
               last_login timestamptz, provider text, role text,
               source text, landing text, brought_in int, bought text, paid_total numeric,
               started_paying text, started_paying_on timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.sheet_check_token(p_token) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    with page as (
      select u.id as pid, lower(btrim(u.email))::text as pemail,
             coalesce(coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(p.student_name), '')), nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), nullif(btrim(u.raw_user_meta_data ->> 'name'), ''))::text as pname,
             nullif(btrim(concat_ws(' ', nullif(btrim(p.dial_code), ''), nullif(btrim(p.phone), ''))), '') as pphone,
             u.created_at as pcreated, u.last_sign_in_at as plast,
             (u.raw_app_meta_data ->> 'provider')::text as pprovider, p.role::text as prole
      from auth.users u
      left join public.profiles p on p.id = u.id
      where u.email is not null and (p_after is null or u.id > p_after)
      order by u.id
      limit least(greatest(p_limit, 1), 1000)
    )
    select pg.pid, pg.pemail, pg.pname, pg.pphone, pg.pcreated, pg.plast, pg.pprovider, pg.prole,
           st.source, st.landing, st.brought_in, st.bought, st.paid_total, st.started_paying, st.started_paying_on
    from page pg
    left join public.sheet_main_stats(array(select pg2.pid from page pg2)) st on st.user_id = pg.pid
    order by pg.pid;
end;
$$;
revoke all on function public.sheet_export(text, uuid, int) from public;
grant execute on function public.sheet_export(text, uuid, int) to anon;

-- The numbered announcement groups: which group each email is in, and whether Google has added it yet.
create or replace function public.sheet_export_groups(p_token text, p_after text default '', p_limit int default 5000)
returns table (email text, group_email text, status text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.sheet_check_token(p_token) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select m.email_normalized::text, m.group_email::text, m.status::text
    from public.promotional_group_members m
    where m.email_normalized > coalesce(p_after, '')
    order by m.email_normalized
    limit least(greatest(p_limit, 1), 10000);
end;
$$;
revoke all on function public.sheet_export_groups(text, text, int) from public;
grant execute on function public.sheet_export_groups(text, text, int) to anon;
