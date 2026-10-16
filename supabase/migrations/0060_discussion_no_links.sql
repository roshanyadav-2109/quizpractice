-- No links in the discussion.
--
-- A comment (or an edit of one) that carries a link is refused here, in the
-- database, so no client can get one through: the insert fails with the
-- message 'links_not_allowed', nothing is stored, and the comment box tells
-- the sender that links are not allowed. It applies to everyone, staff too.
--
-- What counts as a link: anything with http://, https:// or ftp://, anything
-- starting www., a name ending in an address ending that is rarely anything
-- else (.com, .org, .io, .gg, .xyz, .ly, .ai, .edu, .gov, .biz, .tv), and a
-- name ending in an ending that is also an ordinary word or code (.in, .me,
-- .be, .co, .net, .cc, .to, .app and so on) when a path follows it ("t.me/x",
-- "youtu.be/x", "abc.in/x"). So "df.info()", "self.net", "os.path", "3.14",
-- "e.g." and an email address are all left alone.
--
-- Links to our own sites are fine: unknowniitians.com and any subdomain of it
-- (quizspace.unknowniitians.com) are taken out before the check. Only a real
-- address on our domain counts, so "fakeunknowniitians.com",
-- "unknowniitians.com.evil.com" and "unknowniitians.com@evil.com" are still
-- refused, as is a comment with one of our links and any other link.

create or replace function public.discussion_has_link(body text)
returns boolean
language sql
immutable
as $$
  with own as (
    select regexp_replace(
      body,
      $re$(^|[^[:alnum:]_.-])(https?://)?([[:alnum:]-]+\.)*unknowniitians\.com(?![[:alnum:]_.@:-])(/[^[:space:]]*)?$re$,
      '\1',
      'gi'
    ) as body
  )
  select body ~* $re$(https?|ftp)://|(^|[^[:alnum:]_])www\.[[:alnum:]-]$re$
      or body ~* $re$(^|[^[:alnum:]_@/.-])[[:alnum:]][[:alnum:]-]*(\.[[:alnum:]-]+)*\.(com|org|io|gg|xyz|ly|ai|edu|gov|biz|tv)($|[^[:alnum:]_])$re$
      or body ~* $re$(^|[^[:alnum:]_@/.-])[[:alnum:]][[:alnum:]-]*(\.[[:alnum:]-]+)*\.(in|me|be|us|co|net|cc|link|site|online|club|live|app|dev|info|to|page|store|shop)/$re$
  from own
$$;

create or replace function public.discussions_refuse_links()
returns trigger
language plpgsql
as $$
begin
  if public.discussion_has_link(new.body) then
    raise exception 'links_not_allowed'
      using errcode = 'P0001', hint = 'Links cannot be posted in the discussion.';
  end if;
  return new;
end;
$$;

drop trigger if exists discussions_refuse_links on public.discussions;
create trigger discussions_refuse_links
  before insert or update of body on public.discussions
  for each row execute function public.discussions_refuse_links();
