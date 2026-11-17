-- OPPE extra questions: practice sets written for the OPPE courses (topic by topic, easy to hard), in a section of their own
-- beside Week-wise (src/lib/oppe-extra.ts, /oppe-extra). Their exam type is never listed as an exam, like Week-wise practice:
-- inactive, sorted last. Nothing shows until a set's paper is published.
insert into public.exam_types (slug, name, description, is_active, sort_order)
select 'oppe-extra', 'OPPE extra questions', 'Extra practice questions for the OPPE courses, by topic.', false, 99
where not exists (select 1 from public.exam_types where slug = 'oppe-extra');
