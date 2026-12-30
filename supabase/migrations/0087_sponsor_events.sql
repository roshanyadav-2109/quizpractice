-- Our own advertisers' ads, followed person by person: who saw one, who pressed it, who closed it, and who came back
-- from the advertiser's site and after how long (/admin/sponsors).
--
-- One row per thing that happened, sent by the browser to /api/seen, which checks it first:
--   view    half of the ad was on the screen for a second; once per page a browser opens
--   click   the ad was pressed, and the advertiser's page opened in a new tab
--   return  the same browser came back to our tab after a click (same visit id), away_s seconds later
--   close   the cross on an ad inside a paper was pressed
-- Who is signed in comes from the session there, never from the browser. Signing in later puts the account on what that
-- browser did before. Written and read only by the server (the service role): no policies, no grants.

create table if not exists public.sponsor_events (
  id        bigint generated always as identity primary key,
  sponsor   text not null check (sponsor ~ '^[a-z0-9-]{2,60}$'),
  place     text not null check (place ~ '^[a-z-]{2,30}$'),
  kind      text not null check (kind in ('view', 'click', 'return', 'close')),
  visit     uuid,
  away_s    integer check (away_s is null or away_s between 0 and 86400),
  device_id text check (device_id is null or char_length(device_id) <= 64),
  user_id   uuid references public.profiles(id) on delete set null,
  screen    text not null check (screen in ('phone', 'tablet', 'computer')),
  path      text check (path is null or (char_length(path) between 1 and 300 and left(path, 1) = '/')),
  at        timestamptz not null default now()
);

create index if not exists sponsor_events_sponsor_idx on public.sponsor_events (sponsor, at);
create index if not exists sponsor_events_user_idx on public.sponsor_events (user_id) where user_id is not null;
create index if not exists sponsor_events_unclaimed_idx on public.sponsor_events (device_id) where user_id is null;

alter table public.sponsor_events enable row level security;
revoke all on public.sponsor_events from anon, authenticated;

-- One sponsor's events with the person each belongs to: the account, else the browser. Staff are marked, so that our own
-- looking is left out of the numbers.
create or replace function public.sponsor_people_events(p_sponsor text)
returns table (id bigint, person text, user_id uuid, staff boolean, place text, kind text, visit uuid, away_s integer, screen text, at timestamptz)
language sql stable
set search_path = ''
as $$
  select e.id, coalesce(e.user_id::text, 'browser:' || e.device_id, 'unknown:' || e.id), e.user_id,
         coalesce(p.role <> 'student', false), e.place, e.kind, e.visit, e.away_s, e.screen, e.at
    from public.sponsor_events e
    left join public.profiles p on p.id = e.user_id
   where e.sponsor = p_sponsor
$$;

-- The numbers of one sponsor: in all, by day (India), by place and by device. Staff left out.
create or replace function public.sponsor_report(p_sponsor text)
returns jsonb
language sql stable
set search_path = ''
as $$
  with e as materialized (
    select * from public.sponsor_people_events(p_sponsor) where not staff
  ),
  per as (
    select person, min(at) filter (where kind = 'view') as saw, min(at) filter (where kind = 'click') as clicked
      from e group by person
  ),
  cut as (
    select grouping(to_char(at at time zone 'Asia/Kolkata', 'YYYY-MM-DD'), place, screen) as g,
           coalesce(to_char(at at time zone 'Asia/Kolkata', 'YYYY-MM-DD'), place, screen) as label,
           count(*) filter (where kind = 'view') as views,
           count(distinct person) filter (where kind = 'view') as saw,
           count(*) filter (where kind = 'click') as clicks,
           count(distinct person) filter (where kind = 'click') as clicked,
           count(distinct person) filter (where kind = 'return') as returned,
           count(distinct person) filter (where kind = 'close') as closed
      from e
     group by grouping sets ((to_char(at at time zone 'Asia/Kolkata', 'YYYY-MM-DD')), (place), (screen), ())
  ),
  part as (
    select g, jsonb_agg(to_jsonb(cut) - 'g' order by case when g = 3 then label end desc, clicks desc, views desc) as rows from cut group by g
  )
  select jsonb_build_object(
    'since', (select min(at) from e),
    'totals', (select rows -> 0 from part where g = 7),
    'signed_in_clicked', (select count(distinct person) from e where kind = 'click' and user_id is not null),
    'median_away_s', (select percentile_cont(0.5) within group (order by away_s) from e where kind = 'return'),
    'median_to_click_s', (select percentile_cont(0.5) within group (order by extract(epoch from clicked - saw)) from per where clicked >= saw),
    'days', coalesce((select rows from part where g = 3), '[]'::jsonb),
    'places', coalesce((select rows from part where g = 5), '[]'::jsonb),
    'screens', coalesce((select rows from part where g = 6), '[]'::jsonb)
  )
$$;

-- The people behind them, latest first. p_show: clicked, returned, closed, or saw (everyone who saw it).
create or replace function public.sponsor_people(p_sponsor text, p_show text default 'clicked', p_limit integer default 500)
returns jsonb
language sql stable
set search_path = ''
as $$
  with e as materialized (
    select * from public.sponsor_people_events(p_sponsor)
  ),
  people as (
    select e.person, (array_agg(e.user_id) filter (where e.user_id is not null))[1] as uid, bool_or(e.staff) as staff,
           min(e.at) filter (where e.kind = 'view') as saw_at,
           count(*) filter (where e.kind = 'view') as views,
           count(*) filter (where e.kind = 'click') as clicks,
           min(e.at) filter (where e.kind = 'click') as clicked_at,
           (array_agg(e.place order by e.at, e.id) filter (where e.kind = 'click'))[1] as click_place,
           max(e.away_s) filter (where e.kind = 'return') as away_s,
           count(*) filter (where e.kind = 'close') as closes,
           string_agg(distinct e.screen, ', ') as screens,
           max(e.at) as last_at
      from e group by e.person
  )
  select coalesce(jsonb_agg(row order by last_at desc), '[]'::jsonb)
    from (
      select people.last_at, to_jsonb(people) || jsonb_build_object('name', p.display_name, 'email', p.email) as row
        from people
        left join public.profiles p on p.id = people.uid
       where case p_show when 'returned' then away_s is not null when 'closed' then closes > 0 when 'saw' then true else clicks > 0 end
       order by people.last_at desc
       limit least(greatest(p_limit, 1), 1000)
    ) shown
$$;

revoke all on function public.sponsor_people_events(text) from public, anon, authenticated;
revoke all on function public.sponsor_report(text) from public, anon, authenticated;
revoke all on function public.sponsor_people(text, text, integer) from public, anon, authenticated;
grant execute on function public.sponsor_people_events(text) to service_role;
grant execute on function public.sponsor_report(text) to service_role;
grant execute on function public.sponsor_people(text, text, integer) to service_role;
