-- Java runs count against the account, like searches do ----------------------------------------------
--
-- Every Java program a student runs costs the server a JVM (deploy/java-runner). The runner queues and caps
-- its own CPU, but nothing limited one account: a script on a free Google account could keep both runner
-- slots busy all day and leave everyone else with "busy". This adds a per-account limit in the same style as
-- search_limit (0043/0045): a rule on the Protection page, a counter table, and a function the Java route
-- calls before it runs anything.
--
--   code_run_limit   240 Java runs an hour, 1,200 a day, per account. A Submit runs every test, one run each,
--                    so a student working hard on a question uses a few dozen an hour. Staff and teachers
--                    are exempt.

insert into public.risk_rules (key, label, description, mode, params) values
  ('code_run_limit', 'Java run limit', 'Java programs one account may run.', 'enforce', '{"hourly":240,"daily":1200}')
on conflict (key) do nothing;

create table if not exists public.code_runs (
  user_id uuid not null references public.profiles(id) on delete cascade,
  at      timestamptz not null default now()
);
create index if not exists code_runs_idx on public.code_runs (user_id, at desc);

alter table public.code_runs enable row level security;
revoke all on public.code_runs from anon, authenticated;
drop policy if exists code_runs_staff on public.code_runs;
create policy code_runs_staff on public.code_runs for select using ((select public.is_staff()));
grant select on public.code_runs to authenticated;

-- One call per run: true when the run may go ahead, false when the account is over its limit. -------------
create or replace function public.note_code_run()
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  uid  uuid := auth.uid();
  h    int;
  d    int;
  mode text := public.risk_mode('code_run_limit');
begin
  if uid is null then return false; end if;
  if mode = 'off' or public.is_staff() or public.is_teacher() then return true; end if;
  perform pg_advisory_xact_lock(hashtextextended('j' || uid::text, 0));
  -- Only the last day matters, so each account tidies its own old rows as it goes.
  delete from public.code_runs where user_id = uid and at < now() - interval '2 days';
  select count(*) filter (where at > now() - interval '1 hour'), count(*)
    into h, d from public.code_runs where user_id = uid and at > now() - interval '1 day';
  if h >= public.risk_param('code_run_limit', 'hourly', 240) or d >= public.risk_param('code_run_limit', 'daily', 1200) then
    perform public.risk_log(uid, 'code_run_limit', case when mode = 'enforce' then 'refused' else 'would_refuse' end, jsonb_build_object('hour', h, 'day', d));
    return mode <> 'enforce';
  end if;
  insert into public.code_runs (user_id) values (uid);
  return true;
end;
$$;
revoke all on function public.note_code_run() from public, anon;
grant execute on function public.note_code_run() to authenticated;
