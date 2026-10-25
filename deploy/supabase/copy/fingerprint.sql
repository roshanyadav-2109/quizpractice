-- What the copy must match exactly (docs/self-hosted-supabase.md), one line each: every table of public and auth with its row count
-- and a fingerprint of all its rows, and every object of the site's schema (functions, policies, triggers, indexes, constraints,
-- relations, columns, sequences, types, permissions, scheduled jobs) with a fingerprint of its definition. Run on the cloud (inside
-- the copy's snapshot, by dump.sh) and on ours after load.sh: the two outputs must be identical, line for line.
-- Read-only throughout (the snapshot is read-only, and so is the cloud during the move): no temporary table, no DO block. The row
-- fingerprint is an order-free sum of the rows' md5s, so nothing is sorted, with the settings that decide how values print fixed.
-- Every name printed in full (public.x, auth.y), whatever the role's own search path: the cloud's and ours differ.
set search_path = '';
set timezone = 'UTC';
set datestyle = 'ISO, MDY';
set intervalstyle = 'postgres';
set extra_float_digits = 1;
set bytea_output = 'hex';

-- Rows: one query per table, generated here and run by psql's \gexec, in table order.
select format(
  'select %L || '' '' || count(*) || '' '' || coalesce(sum((''x'' || substr(md5(x::text), 1, 15))::bit(60)::bigint), 0) from %s x',
  'rows ' || format('%I.%I', schemaname, tablename), format('%I.%I', schemaname, tablename))
from pg_tables
where schemaname in ('public', 'auth') and tablename <> 'schema_migrations'
order by schemaname, tablename
\gexec

-- Objects, sorted.
select line from (
  select 'function ' || p.oid::regprocedure::text || ' ' || md5(pg_get_functiondef(p.oid)) || ' owner ' || pg_get_userbyid(p.proowner)
         || ' acl ' || coalesce(array_to_string(array(select unnest(p.proacl)::text order by 1), ' '), '-') as line
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p')
  union all
  select 'policy ' || c.relname || '.' || pol.polname || ' ' || pol.polcmd::text || ' '
         || md5(coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || '|' || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), '')
                || '|' || pol.polpermissive::text || '|' || array_to_string(array(select r::regrole::text from unnest(pol.polroles) r order by 1), ','))
  from pg_policy pol join pg_class c on c.oid = pol.polrelid where c.relnamespace = 'public'::regnamespace
  union all
  select 'trigger ' || c.relnamespace::regnamespace::text || '.' || c.relname || '.' || t.tgname || ' ' || md5(pg_get_triggerdef(t.oid))
         || ' ' || t.tgenabled::text
  from pg_trigger t join pg_class c on c.oid = t.tgrelid
  where not t.tgisinternal and c.relnamespace in ('public'::regnamespace, 'auth'::regnamespace)
  union all
  select 'index ' || indexname || ' ' || md5(indexdef) from pg_indexes where schemaname = 'public'
  union all
  select 'constraint ' || c.relname || '.' || con.conname || ' ' || md5(pg_get_constraintdef(con.oid))
  from pg_constraint con join pg_class c on c.oid = con.conrelid where c.relnamespace = 'public'::regnamespace
  union all
  select 'relation ' || c.relname || ' ' || c.relkind::text || ' rls=' || c.relrowsecurity || ' forced=' || c.relforcerowsecurity
         || ' owner ' || pg_get_userbyid(c.relowner)
         || ' acl ' || coalesce(array_to_string(array(select unnest(c.relacl)::text order by 1), ' '), '-')
         || case when c.relkind in ('v', 'm') then ' ' || md5(pg_get_viewdef(c.oid)) else '' end
  from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'S', 'p')
  union all
  select 'column ' || c.relname || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || ' notnull=' || a.attnotnull
         || ' default ' || coalesce(md5(pg_get_expr(d.adbin, d.adrelid)), '-')
         || ' acl ' || coalesce(array_to_string(array(select unnest(a.attacl)::text order by 1), ' '), '-')
  from pg_attribute a join pg_class c on c.oid = a.attrelid
  left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p') and a.attnum > 0 and not a.attisdropped
  union all
  select 'sequence ' || schemaname || '.' || sequencename || ' last ' || coalesce(last_value::text, '-')
  from pg_sequences where schemaname in ('public', 'auth')
  union all
  select 'type ' || t.typname || ' ' || t.typtype::text || ' '
         || md5(coalesce((select string_agg(e.enumlabel, ',' order by e.enumsortorder) from pg_enum e where e.enumtypid = t.oid), ''))
  from pg_type t where t.typnamespace = 'public'::regnamespace and t.typtype in ('e', 'd')
  union all
  select 'schema public owner ' || pg_get_userbyid(nspowner)
         || ' acl ' || coalesce(array_to_string(array(select unnest(nspacl)::text order by 1), ' '), '-')
  from pg_namespace where nspname = 'public'
  union all
  select 'cron ' || jobname || ' ' || schedule || ' ' || md5(command) || ' ' || active::text || ' as ' || username || ' on ' || database
  from cron.job
) objects
order by line;
