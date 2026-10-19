-- How many questions a student has answered in a paper in learning mode, kept beside their saved place so the paper's card can
-- show "NN% done" without reading every answer back.
alter table public.learning_progress add column if not exists answered integer not null default 0;
