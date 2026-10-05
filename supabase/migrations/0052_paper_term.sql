-- A paper known only by the term it was sat in, not its day: the OPPE past papers are named
-- "May 2024 Set 1", "Jan 2025 Set 3". Such a paper keeps session_date empty and its term here
-- ("2024-may"); the site then shows it as "May 2024", in that term, never with an invented day.
alter table public.question_papers
  add column if not exists term text check (term ~ '^[0-9]{4}-(jan|may|sep)$');

comment on column public.question_papers.term is
  'The term a paper was sat in ("2024-may"), for a paper whose day is not known. Ignored when session_date is set.';
