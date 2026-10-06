-- Addresses that are never IP-blocked --------------------------------------------------------------------
--
-- A banned account's addresses are blocked for 24 hours (the ip_block rule). That is wrong for the owner's and
-- the developer's own network: a test account banned from there would lock the people running the site out of
-- it. An address listed here is never reported as blocked. Accounts and browsers are judged as before: this
-- only skips the address block. Add or remove addresses with SQL; the list is not shown anywhere on the site.

create table if not exists public.trusted_ips (
  ip       text primary key,
  note     text,
  added_at timestamptz not null default now()
);
alter table public.trusted_ips enable row level security;
revoke all on public.trusted_ips from anon, authenticated;

insert into public.trusted_ips (ip, note) values ('114.142.164.113', 'Owner and developer network (added 2026-10-06)')
on conflict (ip) do nothing;

create or replace function public.ip_is_blocked(p_ip text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  mode text := public.risk_mode('ip_block');
  hours numeric := public.risk_param('ip_block', 'hours', 24);
  hit   boolean;
begin
  if p_ip is null or p_ip = '' or mode = 'off' then return false; end if;
  if exists (select 1 from public.trusted_ips where ip = p_ip) then return false; end if;
  update public.blocked_ips
     set last_hit = now(),
         expires_at = case when mode = 'enforce' and expires_at is not null then now() + make_interval(hours => hours::int) else expires_at end
   where ip = p_ip and released_at is null and (expires_at is null or expires_at > now());
  hit := found;
  if hit and not exists (select 1 from public.risk_events where ip = p_ip and rule = 'ip_block' and at > now() - interval '1 minute') then
    perform public.risk_log(null, 'ip_block', case when mode = 'enforce' then 'blocked' else 'would_block' end, '{}'::jsonb, p_ip);
  end if;
  return hit and mode = 'enforce';
end;
$$;
