#!/usr/bin/env bash
# Oracle, as root: makes N load-test students (loadtest-<i>@quizspacee.com), trusted by the scraper rules, signed in on our own
# Supabase. Their sign-in cookies go to /root/lt/cookies.json, the papers they use to /root/lt/sets.json. The users-sheet hook is off
# only while they are made and signed in (no test row reaches the sheet), then put back exactly; their group rows are deleted.
#
#   setup.sh 300
set -euo pipefail
N=${1:?usage: setup.sh <count>}
D=/root/lt
R=$(readlink -f /srv/quizspace/current)
q() { docker exec -i supabase-db psql -U supabase_admin -d postgres -qAt -v ON_ERROR_STOP=1 "$@"; }
TEST="email like 'loadtest-%@quizspacee.com'"

[ "$(q -c "select count(*) from auth.users where $TEST" < /dev/null)" = 0 ] || { echo "test accounts exist already: run cleanup.sh"; exit 1; }
[ "$(q -c 'select count(*) from public.sheet_hook' < /dev/null)" = 1 ] || { echo "expected exactly one sheet_hook row"; exit 1; }

# The hook row, kept (mode 600) and put back on any exit.
umask 077
q -c 'select row_to_json(h)::text from public.sheet_hook h' < /dev/null > "$D/sheet_hook.json"
sum_before=$(q -c 'select md5(row_to_json(h)::text) from public.sheet_hook h' < /dev/null)
restore() {
  if [ "$(q -c 'select count(*) from public.sheet_hook' < /dev/null)" = 0 ]; then
    printf 'insert into public.sheet_hook select * from json_populate_record(null::public.sheet_hook, $qsj$%s$qsj$::json);\n' "$(cat "$D/sheet_hook.json")" | q
  fi
  if [ "$(q -c 'select md5(row_to_json(h)::text) from public.sheet_hook h' < /dev/null)" = "$sum_before" ]; then
    echo "users-sheet hook back, identical ($(date +%T))"
  else
    echo "!! THE USERS-SHEET HOOK IS NOT BACK: the row is in $D/sheet_hook.json"
  fi
}
trap restore EXIT
q -c 'delete from public.sheet_hook' < /dev/null
echo "users-sheet hook off ($(date +%T))"

(cd "$R" && node "$D/sessions.mjs" "$N" > "$D/cookies.json")
q < /dev/null -c "insert into public.risk_trusted (user_id, reason) select id, 'Load test 2026-10-26, deleted after' from auth.users where $TEST"
q < /dev/null -c "delete from public.group_signups where user_id in (select id from auth.users where $TEST)"
restore
trap - EXIT

# Papers students really opened this week (published and valid), with a few of each one's questions for explanations.
q < /dev/null -c "
select json_agg(json_build_object('set', s.set_id, 'q', (select json_agg(id) from (select id from public.questions where set_id = s.set_id
  order by number limit 5) x)))
from (select set_id from public.content_access where opened_at > now() - interval '7 days' group by set_id order by count(*) desc limit 300) s" \
  > "$D/sets.json"
echo "test students: $(q -c "select count(*) from auth.users where $TEST" < /dev/null), trusted: $(q -c "select count(*) from public.risk_trusted t join auth.users u on u.id = t.user_id where u.$TEST" < /dev/null), group rows left: $(q -c "select count(*) from public.group_signups g join auth.users u on u.id = g.user_id where u.$TEST" < /dev/null), papers: $(python3 -c "import json; print(len(json.load(open('$D/sets.json'))))")"
