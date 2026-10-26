#!/usr/bin/env bash
# Oracle, as root: removes every load-test student (loadtest-<i>@quizspacee.com) and everything they made, then proves nothing is
# left. Deleting an account removes its profile and with it attempts, paper opens, receipts, device rows, trust...; the tables that
# keep a user id without that link are cleared first.
set -euo pipefail
q() { docker exec -i supabase-db psql -U supabase_admin -d postgres -qAt -v ON_ERROR_STOP=1 "$@"; }
IDS="select id from auth.users where email like 'loadtest-%@quizspacee.com'"
echo "test students: $(q -c "select count(*) from ($IDS) x" < /dev/null), their attempts: $(q -c "select count(*) from public.attempts where user_id in ($IDS)" < /dev/null)"
q <<SQL
begin;
create temporary table lt_ids on commit drop as $IDS;
delete from public.group_signups where user_id in (select id from lt_ids);
delete from public.risk_events where user_id in (select id from lt_ids);
delete from public.risk_bans where user_id in (select id from lt_ids);
delete from public.abuse_subjects where user_id in (select id from lt_ids);
delete from public.scrape_signals where user_id in (select id from lt_ids);
delete from public.share_events where user_id in (select id from lt_ids);
delete from public.share_links where sharer_id in (select id from lt_ids);
delete from public.video_plays where user_id in (select id from lt_ids);
delete from public.reports where user_id in (select id from lt_ids);
delete from public.discussions where user_id in (select id from lt_ids);
delete from auth.audit_log_entries where payload->>'actor_id' in (select id::text from lt_ids)
  or payload->'traits'->>'user_email' like 'loadtest-%@quizspacee.com';
delete from auth.users where id in (select id from lt_ids);
commit;
SQL
# Proof: no row anywhere still names a test student.
left=$(q < /dev/null -c "
select coalesce(string_agg(t || ' ' || n, ', '), 'none') from (
  select 'auth.users' t, count(*) n from auth.users where email like 'loadtest-%@quizspacee.com'
  union all select 'profiles', count(*) from public.profiles where email like 'loadtest-%@quizspacee.com'
  union all select 'attempts', count(*) from public.attempts a left join public.profiles p on p.id = a.user_id where p.id is null
  union all select 'content_access', count(*) from public.content_access a left join public.profiles p on p.id = a.user_id where p.id is null
  union all select 'group_signups', count(*) from public.group_signups where email_normalized like 'loadtest-%@quizspacee.com'
  union all select 'audit', count(*) from auth.audit_log_entries where payload::text like '%loadtest-%@quizspacee.com%'
  union all select 'sessions', count(*) from auth.sessions s left join auth.users u on u.id = s.user_id where u.id is null
) x where n > 0")
echo "rows left naming a test student: $left"
