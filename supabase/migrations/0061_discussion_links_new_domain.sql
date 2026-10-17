-- Quiz Space moved to quizspacee.com (docs/domain-move-quizspacee.md): links to it are our own too.
--
-- The same check as 0060, with quizspacee.com (and any subdomain of it) taken out before the check beside
-- unknowniitians.com. As before only a real address on our domains counts: "fakequizspacee.com",
-- "quizspacee.com.evil.com" and "quizspacee.com@evil.com" are still refused.

create or replace function public.discussion_has_link(body text)
returns boolean
language sql
immutable
as $$
  with own as (
    select regexp_replace(
      body,
      $re$(^|[^[:alnum:]_.-])(https?://)?([[:alnum:]-]+\.)*(unknowniitians\.com|quizspacee\.com)(?![[:alnum:]_.@:-])(/[^[:space:]]*)?$re$,
      '\1',
      'gi'
    ) as body
  )
  select body ~* $re$(https?|ftp)://|(^|[^[:alnum:]_])www\.[[:alnum:]-]$re$
      or body ~* $re$(^|[^[:alnum:]_@/.-])[[:alnum:]][[:alnum:]-]*(\.[[:alnum:]-]+)*\.(com|org|io|gg|xyz|ly|ai|edu|gov|biz|tv)($|[^[:alnum:]_])$re$
      or body ~* $re$(^|[^[:alnum:]_@/.-])[[:alnum:]][[:alnum:]-]*(\.[[:alnum:]-]+)*\.(in|me|be|us|co|net|cc|link|site|online|club|live|app|dev|info|to|page|store|shop)/$re$
  from own
$$;
