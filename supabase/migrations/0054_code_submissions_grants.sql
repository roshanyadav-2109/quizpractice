-- code_submissions: signed-in students may read and add their own rows, nothing else ------------------
--
-- 0051 meant "select and insert only" but only revoked from anon; Supabase's defaults had already given the
-- signed-in role every privilege on the new table (update, delete, truncate, trigger, references). Row-level
-- security stops update and delete, since no policy allows them, and the data API has no truncate, so nothing
-- was reachable; this makes the grants say what the policies mean, so a later policy cannot open them by accident.

revoke update, delete, truncate, references, trigger on public.code_submissions from authenticated;
