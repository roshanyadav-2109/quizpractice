-- Makes the Supabase foundation of a fresh self-hosted database the same as the cloud project's (docs/self-hosted-supabase.md):
-- what Supabase's own set-up steps leave different, found by comparing the two with skeleton.sql. Run once, as supabase_admin,
-- after the first start and before the copy; then skeleton.sql must show no difference from the cloud.

-- The scheduled jobs (pg_cron) and web calls (pg_net), switched on as the cloud has them. Created as postgres, as the dashboard
-- does, so Supabase's own hooks give them the cloud's permissions.
set role postgres;
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
reset role;

-- Realtime's role and schema permissions, as on the cloud (the site does not use realtime; the cloud has them all the same).
do $$
begin
  if not exists (select from pg_roles where rolname = 'supabase_realtime_admin') then
    create role supabase_realtime_admin noinherit nologin;
  end if;
end $$;
grant anon, authenticated, service_role to supabase_realtime_admin;
alter role supabase_realtime_admin set search_path to public, extensions, realtime;
grant usage, create on schema realtime to supabase_realtime_admin;
grant usage on schema realtime to anon, authenticated, service_role;
grant usage on schema realtime to postgres with grant option;
alter default privileges for role supabase_admin in schema realtime grant insert, select on tables to postgres with grant option;

-- supabase_admin's search path, written as on the cloud.
alter role supabase_admin set search_path to "$user", public, auth, extensions;

-- The query statistics views belong to postgres on the cloud (the dashboard reads them as postgres).
alter view extensions.pg_stat_statements owner to postgres;
alter view extensions.pg_stat_statements_info owner to postgres;
grant all on extensions.pg_stat_statements, extensions.pg_stat_statements_info to dashboard_user;
