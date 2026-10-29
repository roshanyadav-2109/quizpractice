-- An account made since tracking began (src/lib/source/decide.ts, TRACKING_FROM) with no source kept reads "not recorded"
-- in the users sheet, as on the main site; one made before it stays empty. Before this, both were empty, so a new account
-- whose browser kept nothing looked like an old one. Otherwise as in migration 0072.

create or replace function public.signup_source_text(p_user uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when s.user_id is null then
      case when u.created_at >= timestamptz '2026-10-28T20:20:00Z' then 'not recorded' end
    when s.kind in ('ref', 'auto') then s.value
    when s.kind = 'none' then 'not recorded'
    else (
      select case
               when l.code is null then 'shared link (code not on record)'
               else case
                      when x.sharer is null then 'shared by a student who was not signed in'
                      when x.sharer = s.user_id then 'own shared link'
                      else 'shared by ' || coalesce(nullif(btrim(p.display_name), ''), 'a student') || coalesce(' (' || p.email || ')', '')
                    end
                    || ' · '
                    || case l.channel
                         when 'whatsapp' then 'WhatsApp'
                         when 'telegram' then 'Telegram'
                         when 'discord' then 'Discord'
                         when 'copy' then 'copied link'
                         when 'native' then 'share menu'
                         else 'link'
                       end
             end
      from (select public.share_sharer(s.value) as sharer) x
      left join public.share_links l on l.code = s.value
      left join public.profiles p on p.id = x.sharer
    )
  end
  from auth.users u
  left join public.signup_sources s on s.user_id = u.id
  where u.id = p_user;
$$;

revoke all on function public.signup_source_text(uuid) from public, anon, authenticated;
grant execute on function public.signup_source_text(uuid) to service_role;
