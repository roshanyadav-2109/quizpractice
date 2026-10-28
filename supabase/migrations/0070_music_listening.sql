-- Who listens to what in the study-music player (components/music/FocusMusic.tsx), when, where, and for how long.
--
-- The student's browser counts the seconds each song actually plays (paused, buffering and waiting do not count) and
-- reports them every few minutes and on leaving the screen (/api/music/played, src/lib/music/listening.ts). Each song
-- played is one row, however many reports it takes: the browser names every play with a random key, and a later report
-- of the same play only raises its seconds and says how it ended. The searches typed into the player are kept too.
-- Read on /admin/music (music_report below).
--
-- Written and read only by the server (the service role): no policies, no grants.

create table if not exists public.music_plays (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  play_key    text not null,
  video_id    text not null,
  title       text,
  channel     text,
  -- How the song was chosen: a station, a search result, the popular list shown before a search, one of the results
  -- after the picked one (they play on by themselves), or a pasted link.
  source      text not null check (source in ('station', 'search', 'popular', 'up-next', 'link')),
  station     text,
  query       text,
  -- Where the student was: the paper (its set) and the screen.
  set_id      uuid,
  mode        text check (mode in ('exam', 'learning', 'review', 'mistakes')),
  device      text check (device in ('phone', 'tablet', 'computer')),
  started_at  timestamptz not null,
  last_at     timestamptz not null default now(),
  seconds     integer not null default 0 check (seconds >= 0),
  -- How it ended; null while it may still be playing.
  ended       text check (ended in ('finished', 'skipped', 'stopped', 'left')),
  unique (user_id, play_key)
);

create index if not exists music_plays_user_idx on public.music_plays (user_id, started_at desc);
create index if not exists music_plays_started_idx on public.music_plays (started_at desc);

create table if not exists public.music_searches (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  query       text not null,
  searched_at timestamptz not null,
  set_id      uuid,
  mode        text
);

create index if not exists music_searches_user_idx on public.music_searches (user_id, searched_at desc);
create index if not exists music_searches_at_idx on public.music_searches (searched_at desc);

alter table public.music_plays enable row level security;
alter table public.music_searches enable row level security;
revoke all on public.music_plays from anon, authenticated;
revoke all on public.music_searches from anon, authenticated;

-- One report from a student's browser, in one call: its plays (new ones added, known ones raised) and its searches.
-- `ago` is seconds before now, so a wrong clock on the student's device cannot misdate anything. A review screen names
-- its attempt, and the attempt names the paper.
create or replace function public.record_music(
  p_user uuid,
  p_set uuid,
  p_attempt uuid,
  p_mode text,
  p_device text,
  p_plays jsonb,
  p_searches jsonb
) returns void
language plpgsql
set search_path = ''
as $$
declare
  v_set uuid := coalesce(p_set, (select a.set_id from public.attempts a where a.id = p_attempt));
begin
  insert into public.music_plays as m
    (user_id, play_key, video_id, title, channel, source, station, query, set_id, mode, device, started_at, last_at, seconds, ended)
  select p_user, p->>'key', p->>'video', nullif(p->>'title', ''), nullif(p->>'channel', ''), p->>'source',
         nullif(p->>'station', ''), nullif(p->>'query', ''), v_set, p_mode, p_device,
         now() - make_interval(secs => (p->>'ago')::int), now(), (p->>'seconds')::int, nullif(p->>'ended', '')
  from jsonb_array_elements(coalesce(p_plays, '[]'::jsonb)) p
  on conflict (user_id, play_key) do update set
    seconds = greatest(m.seconds, excluded.seconds),
    last_at = excluded.last_at,
    ended   = coalesce(excluded.ended, m.ended),
    title   = coalesce(m.title, excluded.title),
    channel = coalesce(m.channel, excluded.channel);

  insert into public.music_searches (user_id, query, searched_at, set_id, mode)
  select p_user, s->>'q', now() - make_interval(secs => (s->>'ago')::int), v_set, p_mode
  from jsonb_array_elements(coalesce(p_searches, '[]'::jsonb)) s;
end;
$$;

-- Everything /admin/music shows, since a moment and for everyone or one student, in one call. "Listening now" is a play
-- reported in the last 6 minutes that has not ended (a playing song is reported every 5).
create or replace function public.music_report(p_since timestamptz, p_user uuid default null)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with plays as (
    select m.*, pr.display_name as name, pr.email
    from public.music_plays m
    left join public.profiles pr on pr.id = m.user_id
    where m.started_at >= p_since and (p_user is null or m.user_id = p_user)
  ),
  searches as (
    select s.*
    from public.music_searches s
    where s.searched_at >= p_since and (p_user is null or s.user_id = p_user)
  ),
  papers as (
    select qs.id as set_id,
           concat_ws(' · ', sub.name, et.name, to_char(qp.session_date, 'Mon YYYY')) as paper
    from public.question_sets qs
    join public.question_papers qp on qp.id = qs.paper_id
    left join public.subjects sub on sub.id = qp.subject_id
    left join public.exam_types et on et.id = qp.exam_type_id
    where qs.id in (select distinct set_id from plays where set_id is not null)
  )
  select jsonb_build_object(
    'totals', (
      select jsonb_build_object(
        'plays', count(*),
        'listeners', count(distinct user_id),
        'seconds', coalesce(sum(seconds), 0),
        'songs', count(distinct video_id),
        'searches', (select count(*) from searches),
        'now', count(*) filter (where ended is null and last_at > now() - interval '6 minutes')
      ) from plays
    ),
    'now', coalesce((
      select jsonb_agg(row_to_json(x)) from (
        select p.user_id, p.name, p.email, p.video_id, p.title, p.channel, p.source, p.station, p.started_at, p.seconds,
               p.mode, pa.paper
        from plays p left join papers pa on pa.set_id = p.set_id
        where p.ended is null and p.last_at > now() - interval '6 minutes'
        order by p.started_at desc
      ) x
    ), '[]'::jsonb),
    'students', coalesce((
      select jsonb_agg(row_to_json(x)) from (
        select p.user_id, max(p.name) as name, max(p.email) as email, count(*) as plays, sum(p.seconds) as seconds,
               count(distinct p.video_id) as songs, min(p.started_at) as first_at, max(p.last_at) as last_at,
               count(distinct (p.started_at at time zone 'Asia/Kolkata')::date) as days,
               (select q.title from plays q where q.user_id = p.user_id and q.title is not null
                group by q.title order by sum(q.seconds) desc limit 1) as top_song
        from plays p
        group by p.user_id
        order by sum(p.seconds) desc
        limit 300
      ) x
    ), '[]'::jsonb),
    'songs', coalesce((
      select jsonb_agg(row_to_json(x)) from (
        select video_id, max(title) as title, max(channel) as channel, count(*) as plays, count(distinct user_id) as listeners,
               sum(seconds) as seconds, count(*) filter (where ended = 'skipped') as skipped
        from plays
        group by video_id
        order by count(*) desc, sum(seconds) desc
        limit 100
      ) x
    ), '[]'::jsonb),
    'sources', coalesce((
      select jsonb_agg(row_to_json(x)) from (
        select source, station, count(*) as plays, count(distinct user_id) as listeners, sum(seconds) as seconds
        from plays
        group by source, station
        order by sum(seconds) desc
      ) x
    ), '[]'::jsonb),
    'hours', coalesce((
      select jsonb_agg(row_to_json(x)) from (
        select extract(hour from started_at at time zone 'Asia/Kolkata')::int as hour, count(*) as plays, sum(seconds) as seconds
        from plays
        group by 1
        order by 1
      ) x
    ), '[]'::jsonb),
    'modes', coalesce((
      select jsonb_agg(row_to_json(x)) from (
        select coalesce(mode, 'unknown') as mode, coalesce(device, 'unknown') as device, count(*) as plays,
               count(distinct user_id) as listeners, sum(seconds) as seconds
        from plays
        group by 1, 2
        order by sum(seconds) desc
      ) x
    ), '[]'::jsonb),
    'queries', coalesce((
      select jsonb_agg(row_to_json(x)) from (
        select lower(btrim(query)) as query, count(*) as times, count(distinct user_id) as people, max(searched_at) as last_at
        from searches
        group by 1
        order by count(*) desc, max(searched_at) desc
        limit 100
      ) x
    ), '[]'::jsonb),
    'searches', coalesce((
      select jsonb_agg(row_to_json(x)) from (
        select s.searched_at, s.query, s.mode, pr.display_name as name, pr.email, s.user_id
        from searches s left join public.profiles pr on pr.id = s.user_id
        order by s.searched_at desc
        limit case when p_user is null then 100 else 500 end
      ) x
    ), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(row_to_json(x)) from (
        select p.user_id, p.name, p.email, p.video_id, p.title, p.channel, p.source, p.station, p.query, p.started_at,
               p.last_at, p.seconds, p.ended, p.mode, p.device, pa.paper,
               -- Not ended, and nothing heard of it since the reports stopped: the screen went without saying so.
               (p.ended is null and p.last_at <= now() - interval '6 minutes') as quiet
        from plays p left join papers pa on pa.set_id = p.set_id
        order by p.started_at desc
        limit case when p_user is null then 200 else 1000 end
      ) x
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.record_music(uuid, uuid, uuid, text, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.music_report(timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.record_music(uuid, uuid, uuid, text, text, jsonb, jsonb) to service_role;
grant execute on function public.music_report(timestamptz, uuid) to service_role;
