-- 0074_question_links.sql — educators link the same question across sets
--
-- Copies of a question share explanations through their fingerprint (0025). A picture-only question's fingerprint is
-- which picture it is, not what it shows, and each set's paper was cropped on its own: the same question in sets QEF2,
-- QEF3 and QEF4 never shares. Educators of the subject (and admins) now link such copies by hand.
--
-- A link set is a group of questions (question_links). Each linked question gets its own explanation rows, copies of
-- the source's (solutions.copied_from names the row they copy, the root). While linked, a family follows itself: an
-- edit, a new video, a review decision or a deletion on any row of it lands on every row (the solutions_links_*
-- triggers), and a new explanation written on one linked question is copied to the others. Unlinking a question asks
-- whether its copies stay (they become its own and stop following) or go.
--
-- The RPCs below are the only way in; each checks can_teach_question() on every question it touches.

create table public.question_links (
  question_id uuid primary key references public.questions(id) on delete cascade,
  link_id     uuid not null,
  linked_by   uuid references public.profiles(id) on delete set null,
  linked_at   timestamptz not null default now()
);
create index question_links_link_idx on public.question_links(link_id);

alter table public.question_links enable row level security;
revoke all on public.question_links from anon, authenticated;

alter table public.solutions
  add column copied_from uuid references public.solutions(id) on delete cascade;
create index solutions_copied_from_idx on public.solutions(copied_from) where copied_from is not null;

comment on column public.solutions.copied_from is
  'The explanation this row copies onto a linked question (0074). While set, the two follow each other.';

-- The RPCs and the triggers' own writes set this for the transaction, so the triggers below leave them alone.
create or replace function public._links_quiet()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(current_setting('qs.question_links', true), '') = 'on';
$$;

-- Every explanation a question shows (its own, and its fingerprint group's), as family roots.
create or replace function public._link_roots(qid uuid)
returns table (root uuid)
language sql
stable
security definer
set search_path = public
as $$
  with t as (
    select q.id, case when public.fingerprint_shareable(q.fingerprint) then q.fingerprint end as fp
    from public.questions q where q.id = qid
  )
  select distinct coalesce(s.copied_from, s.id)
  from t
  join public.solutions s on s.question_id = t.id or (t.fp is not null and s.fingerprint = t.fp)
  where s.kind <> 'community' and s.status <> 'rejected';
$$;

-- Puts a copy of family `p_root` on question `p_target`, unless it is there already. When the target holds the same
-- author's explanation of the same part (written, or video), the database allows only one, so that row becomes the copy.
create or replace function public._link_copy(p_root uuid, p_target uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.solutions%rowtype;
  v_existing uuid;
begin
  select * into r from public.solutions where id = p_root;
  if not found or r.question_id = p_target then
    return false;
  end if;
  if exists (select 1 from public.solutions s where s.question_id = p_target and (s.id = p_root or s.copied_from = p_root)) then
    return false;
  end if;

  if r.kind = 'authored' and r.author_id is not null then
    select s.id into v_existing
    from public.solutions s
    where s.question_id = p_target and s.kind = 'authored' and s.author_id = r.author_id
      and (s.video_url is null) = (r.video_url is null)
    limit 1;
  end if;

  if v_existing is not null then
    -- Its own copies (if any) move to the family it joins.
    update public.solutions set copied_from = p_root where copied_from = v_existing;
    update public.solutions
    set copied_from = p_root, body = r.body, video_url = r.video_url, status = r.status,
        submitted_at = r.submitted_at, review_note = r.review_note, reviewed_by = r.reviewed_by, reviewed_at = r.reviewed_at
    where id = v_existing;
  else
    insert into public.solutions
      (question_id, kind, body, video_url, author_id, status, submitted_at, review_note, reviewed_by, reviewed_at, copied_from)
    values
      (p_target, r.kind, r.body, r.video_url, r.author_id, r.status, r.submitted_at, r.review_note, r.reviewed_by, r.reviewed_at, p_root);
  end if;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Following
-- ---------------------------------------------------------------------------

-- A new explanation on a linked question is copied to the other questions of its link set.
create or replace function public.solutions_links_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_link uuid;
  v_target uuid;
begin
  if public._links_quiet() or new.copied_from is not null or new.question_id is null or new.kind = 'community' then
    return null;
  end if;
  select link_id into v_link from public.question_links where question_id = new.question_id;
  if v_link is null then
    return null;
  end if;

  perform set_config('qs.question_links', 'on', true);
  for v_target in
    select question_id from public.question_links where link_id = v_link and question_id <> new.question_id
  loop
    perform public._link_copy(new.id, v_target);
  end loop;
  perform set_config('qs.question_links', '', true);
  return null;
end;
$$;

-- An edit, a new or removed video, a submission or a review decision on any row of a family lands on all of it.
create or replace function public.solutions_links_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_root uuid := coalesce(new.copied_from, new.id);
begin
  if public._links_quiet() then
    return null;
  end if;
  if new.copied_from is null and not exists (select 1 from public.solutions where copied_from = new.id) then
    return null;
  end if;

  perform set_config('qs.question_links', 'on', true);
  update public.solutions s
  set body = new.body, video_url = new.video_url, status = new.status, submitted_at = new.submitted_at,
      review_note = new.review_note, reviewed_by = new.reviewed_by, reviewed_at = new.reviewed_at
  where (s.id = v_root or s.copied_from = v_root) and s.id <> new.id
    and (s.body, s.video_url, s.status, s.submitted_at, s.review_note, s.reviewed_by, s.reviewed_at)
        is distinct from (new.body, new.video_url, new.status, new.submitted_at, new.review_note, new.reviewed_by, new.reviewed_at);
  perform set_config('qs.question_links', '', true);
  return null;
end;
$$;

-- Deleting any row of a family deletes the family (deleting the root takes its copies through the foreign key).
-- Only a delete someone asked for: not the cascade itself, and not the link RPCs' own clean-up.
create or replace function public.solutions_links_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public._links_quiet() or pg_trigger_depth() > 1 or old.copied_from is null then
    return null;
  end if;
  delete from public.solutions where id = old.copied_from;
  return null;
end;
$$;

-- The review guard of 0024, except for the link machinery's own writes: a copy takes its family's status and review
-- as they are (the row they come from passed the guard already), so an untrusted educator linking a live explanation
-- does not send its copies to review.
create or replace function public.solutions_review_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or public.is_staff() or public._links_quiet() then
    return new;   -- the service role, scripts, staff and link copies are trusted as they are
  end if;

  -- The author never writes the review fields; the database does, below.
  if tg_op = 'UPDATE' then
    new.review_note := old.review_note;
    new.reviewed_by := old.reviewed_by;
    new.reviewed_at := old.reviewed_at;
  else
    new.review_note := null;
    new.reviewed_by := null;
    new.reviewed_at := null;
  end if;

  if new.status = 'approved' and not public.my_auto_publish() and (
       tg_op = 'INSERT'
       or old.status is distinct from 'approved'
       or new.body is distinct from old.body
       or new.video_url is distinct from old.video_url
     ) then
    new.status := 'pending';
    new.submitted_at := now();
  end if;

  -- However it left (demoted above, or resubmitted as pending), a live
  -- explanation its author took back tells the reviewer why it is back.
  if tg_op = 'UPDATE' and old.status = 'approved' and new.status <> 'approved' then
    new.review_note := 'Edited by the author after it was published.';
  end if;

  return new;
end;
$$;

create trigger solutions_links_insert
  after insert on public.solutions
  for each row execute function public.solutions_links_insert();

create trigger solutions_links_update
  after update of body, video_url, status, submitted_at, review_note, reviewed_by, reviewed_at on public.solutions
  for each row execute function public.solutions_links_update();

create trigger solutions_links_delete
  after delete on public.solutions
  for each row execute function public.solutions_links_delete();

-- ---------------------------------------------------------------------------
-- RPCs for the studio
-- ---------------------------------------------------------------------------

-- A question's answer key as comparable text: the typed answer, or its correct options' content.
create or replace function public._answer_key(qid uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when q.type in ('numerical', 'programming', 'subjective') then lower(btrim(coalesce(q.correct_answer, '')))
    else coalesce((select string_agg(public.fp_blocks(o.content), '|' order by public.fp_blocks(o.content))
                   from public.question_options o where o.question_id = q.id and o.is_correct), '')
  end
  from public.questions q where q.id = qid;
$$;

-- The questions linked to `qid`, then likely copies of it in other sets: same subject, exam and date, same type,
-- not already sharing its explanations. same_answer: the answer key matches (a picture option rarely does, so the
-- educator compares the pictures).
create or replace function public.question_link_candidates(qid uuid)
returns table (
  question_id uuid,
  set_id      uuid,
  set_code    text,
  number      int,
  linked      boolean,
  same_answer boolean,
  explained   int,
  videos      int
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_link uuid;
  v_answer text := public._answer_key(qid);
begin
  if not public.can_teach_question(qid) then
    raise exception 'You are not assigned to this subject.' using errcode = '42501';
  end if;
  select l.link_id into v_link from public.question_links l where l.question_id = qid;

  return query
  with me as (
    select q.id, q.type, q.set_id, q.number, qp.subject_id, qp.exam_type_id, qp.session_date, public.group_key(q.id) as gk
    from public.questions q
    join public.question_sets st on st.id = q.set_id
    join public.question_papers qp on qp.id = st.paper_id
    where q.id = qid
  ),
  pool as (
    select q.id, q.set_id, st.set_code, q.number, true as linked
    from public.question_links l
    join public.questions q on q.id = l.question_id
    join public.question_sets st on st.id = q.set_id
    where v_link is not null and l.link_id = v_link and l.question_id <> qid
    union all
    select q.id, q.set_id, st.set_code, q.number, false
    from me
    join public.question_papers qp
      on qp.subject_id = me.subject_id and qp.exam_type_id = me.exam_type_id
     and qp.session_date is not distinct from me.session_date
    join public.question_sets st on st.paper_id = qp.id and st.id <> me.set_id
    join public.questions q on q.set_id = st.id and q.type = me.type
    where not exists (select 1 from public.question_links l where l.question_id = q.id and l.link_id = v_link)
      and public.group_key(q.id) <> me.gk
  ),
  keyed as (
    select p.*, public._answer_key(p.id) as answer from pool p
  )
  select k.id, k.set_id, k.set_code, k.number, k.linked,
         coalesce(k.answer <> '' and k.answer = v_answer, false),
         (select count(*)::int from public.solutions s where s.question_id = k.id and s.kind <> 'community' and s.status <> 'rejected'),
         (select count(*)::int from public.solutions s where s.question_id = k.id and s.kind <> 'community' and s.status <> 'rejected' and s.video_url is not null)
  from keyed k, me
  order by k.linked desc, coalesce(k.answer <> '' and k.answer = v_answer, false) desc,
           abs(k.number - me.number), k.set_code
  limit 40;
end;
$$;

-- When the copy is not among the likely ones, the educator finds it themselves: every set of the subject's papers...
create or replace function public.question_link_sets(qid uuid)
returns table (
  set_id       uuid,
  set_code     text,
  exam_name    text,
  session_date date
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  if not public.can_teach_question(qid) then
    raise exception 'You are not assigned to this subject.' using errcode = '42501';
  end if;

  return query
  select st.id, st.set_code, et.name, qp.session_date
  from public.questions q
  join public.question_sets s0 on s0.id = q.set_id
  join public.question_papers p0 on p0.id = s0.paper_id
  join public.question_papers qp on qp.subject_id = p0.subject_id
  join public.exam_types et on et.id = qp.exam_type_id
  join public.question_sets st on st.paper_id = qp.id
  where q.id = qid
  order by qp.session_date desc nulls last, et.sort_order, et.name, st.sort_order, st.set_code;
end;
$$;

-- ...and then the questions of the set they open (the same columns as question_link_candidates). A question already
-- sharing this one's explanations is left out; one in the same set may be linked (the same question twice in a set).
create or replace function public.question_link_set_questions(qid uuid, p_set uuid)
returns table (
  question_id uuid,
  set_id      uuid,
  set_code    text,
  number      int,
  linked      boolean,
  same_answer boolean,
  explained   int,
  videos      int
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_link uuid;
  v_answer text := public._answer_key(qid);
  v_gk text := public.group_key(qid);
begin
  if not public.can_teach_question(qid) or not exists (
    select 1
    from public.question_sets st
    join public.question_papers qp on qp.id = st.paper_id
    where st.id = p_set and public.can_teach_subject(qp.subject_id)
  ) then
    raise exception 'You are not assigned to this subject.' using errcode = '42501';
  end if;
  select l.link_id into v_link from public.question_links l where l.question_id = qid;

  return query
  select q.id, q.set_id, st.set_code, q.number,
         coalesce(l.link_id = v_link, false),
         coalesce(public._answer_key(q.id) <> '' and public._answer_key(q.id) = v_answer, false),
         (select count(*)::int from public.solutions s where s.question_id = q.id and s.kind <> 'community' and s.status <> 'rejected'),
         (select count(*)::int from public.solutions s where s.question_id = q.id and s.kind <> 'community' and s.status <> 'rejected' and s.video_url is not null)
  from public.questions q
  join public.question_sets st on st.id = q.set_id
  left join public.question_links l on l.question_id = q.id
  where q.set_id = p_set and q.id <> qid and public.group_key(q.id) <> v_gk
  order by q.number;
end;
$$;

-- The explanations each of these questions shows now (not rejected, not community), for the pick-one screen.
create or replace function public.question_link_solutions(qids uuid[])
returns table (
  question_id  uuid,
  id           uuid,
  kind         public.solution_kind,
  body         jsonb,
  video_url    text,
  author_name  text,
  status       public.moderation_status,
  submitted_at timestamptz,
  root         uuid
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_q uuid;
begin
  if cardinality(qids) > 20 then
    raise exception 'Too many questions at once.' using errcode = '22023';
  end if;
  foreach v_q in array qids loop
    if not public.can_teach_question(v_q) then
      raise exception 'You are not assigned to this subject.' using errcode = '42501';
    end if;
  end loop;

  return query
  select t.qid, s.id, s.kind, s.body, s.video_url, p.display_name, s.status, s.submitted_at, coalesce(s.copied_from, s.id)
  from unnest(qids) as t(qid)
  join public.questions q on q.id = t.qid
  join public.solutions s
    on s.question_id = q.id
    or (public.fingerprint_shareable(q.fingerprint) and s.fingerprint = q.fingerprint)
  left join public.profiles p on p.id = s.author_id
  where s.kind <> 'community' and s.status <> 'rejected'
  order by t.qid, s.created_at;
end;
$$;

-- Links `p_questions` with `p_source` (and everything already linked to any of them) into one set. The source's
-- explanations are copied onto every other question; copies of any other explanation on those questions go, and
-- what a question wrote itself stays on it alone. Returns how many copies were made.
create or replace function public.link_questions(p_source uuid, p_questions uuid[])
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_members uuid[];
  v_link uuid;
  v_q uuid;
  v_root uuid;
  v_roots uuid[];
  v_made int := 0;
begin
  if p_source is null or coalesce(cardinality(p_questions), 0) = 0 or cardinality(p_questions) > 20 then
    raise exception 'Choose the questions to link.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('question_links'));

  -- Everything that ends up in the set: the source, the chosen questions, and whatever they are linked to already.
  select array_agg(distinct x) into v_members
  from (
    select unnest(p_questions || p_source) as x
    union
    select l2.question_id
    from public.question_links l1
    join public.question_links l2 on l2.link_id = l1.link_id
    where l1.question_id = any (p_questions || p_source)
  ) m;

  if cardinality(v_members) > 40 then
    raise exception 'A link set holds at most 40 questions.' using errcode = '22023';
  end if;
  foreach v_q in array v_members loop
    if not exists (select 1 from public.questions where id = v_q) then
      raise exception 'A question to link no longer exists.' using errcode = '22023';
    end if;
    if not public.can_teach_question(v_q) then
      raise exception 'You are not assigned to every subject of these questions.' using errcode = '42501';
    end if;
  end loop;
  if exists (
    select 1 from unnest(v_members) a(id), unnest(v_members) b(id)
    where a.id < b.id and public.group_key(a.id) = public.group_key(b.id)
  ) then
    raise exception 'Two of these questions already share their explanations.' using errcode = '22023';
  end if;

  select l.link_id into v_link from public.question_links l where l.question_id = p_source;
  if v_link is null then
    select l.link_id into v_link from public.question_links l where l.question_id = any (v_members) limit 1;
  end if;
  v_link := coalesce(v_link, gen_random_uuid());

  insert into public.question_links (question_id, link_id, linked_by)
  select m, v_link, auth.uid() from unnest(v_members) m
  on conflict (question_id) do update set link_id = excluded.link_id
  where question_links.link_id <> excluded.link_id;

  perform set_config('qs.question_links', 'on', true);

  select coalesce(array_agg(root), '{}') into v_roots from public._link_roots(p_source);

  -- Copies on the other questions of a family that lost go; the question it was written for keeps it.
  delete from public.solutions s
  where s.question_id = any (v_members) and s.question_id <> p_source
    and s.copied_from is not null and not (s.copied_from = any (v_roots));

  foreach v_q in array v_members loop
    continue when v_q = p_source;
    foreach v_root in array v_roots loop
      if public._link_copy(v_root, v_q) then
        v_made := v_made + 1;
      end if;
    end loop;
  end loop;

  perform set_config('qs.question_links', '', true);
  return v_made;
end;
$$;

-- Takes `qid` out of its link set. p_keep: its copies stay on it as its own (and stop following); otherwise they go.
-- Explanations first written on it that were copied elsewhere stay with the other questions either way.
create or replace function public.unlink_question(qid uuid, p_keep boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_link uuid;
  r record;
  v_new_root uuid;
  v_left uuid[];
begin
  if not public.can_teach_question(qid) then
    raise exception 'You are not assigned to this subject.' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtext('question_links'));
  select link_id into v_link from public.question_links where question_id = qid;
  if v_link is null then
    return;
  end if;

  perform set_config('qs.question_links', 'on', true);

  for r in select s.id, s.copied_from from public.solutions s where s.question_id = qid loop
    if r.copied_from is null then
      -- A root: one of its copies on the other questions takes over the family.
      select s.id into v_new_root from public.solutions s where s.copied_from = r.id order by s.created_at limit 1;
      if v_new_root is null then
        continue;
      end if;
      update public.solutions set copied_from = null where id = v_new_root;
      update public.solutions set copied_from = v_new_root where copied_from = r.id;
      if not p_keep then
        delete from public.solutions where id = r.id;
      end if;
    elsif p_keep then
      update public.solutions set copied_from = null where id = r.id;
    else
      delete from public.solutions where id = r.id;
    end if;
  end loop;

  delete from public.question_links where question_id = qid;

  -- A set of one is no set: its last question's copies become its own.
  select array_agg(question_id) into v_left from public.question_links where link_id = v_link;
  if cardinality(v_left) = 1 then
    update public.solutions set copied_from = null where question_id = v_left[1] and copied_from is not null;
    delete from public.question_links where link_id = v_link;
  end if;

  perform set_config('qs.question_links', '', true);
end;
$$;

revoke all on function public._links_quiet() from public, anon, authenticated;
revoke all on function public._answer_key(uuid) from public, anon, authenticated;
revoke all on function public._link_roots(uuid) from public, anon, authenticated;
revoke all on function public._link_copy(uuid, uuid) from public, anon, authenticated;
revoke all on function public.solutions_links_insert() from public, anon, authenticated;
revoke all on function public.solutions_links_update() from public, anon, authenticated;
revoke all on function public.solutions_links_delete() from public, anon, authenticated;
revoke all on function public.question_link_candidates(uuid) from public, anon;
revoke all on function public.question_link_solutions(uuid[]) from public, anon;
revoke all on function public.link_questions(uuid, uuid[]) from public, anon;
revoke all on function public.unlink_question(uuid, boolean) from public, anon;
grant execute on function public.question_link_candidates(uuid) to authenticated;
grant execute on function public.question_link_solutions(uuid[]) to authenticated;
revoke all on function public.question_link_sets(uuid) from public, anon;
revoke all on function public.question_link_set_questions(uuid, uuid) from public, anon;
grant execute on function public.question_link_sets(uuid) to authenticated;
grant execute on function public.question_link_set_questions(uuid, uuid) to authenticated;
grant execute on function public.link_questions(uuid, uuid[]) to authenticated;
grant execute on function public.unlink_question(uuid, boolean) to authenticated;
