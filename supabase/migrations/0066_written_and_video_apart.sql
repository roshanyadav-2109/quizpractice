-- A teacher's written explanation and their video are separate things: either can be added, saved and submitted on
-- its own, in any order, and a written explanation already on a question (another teacher's, or one that came with
-- the import) never stands in the way of a video.
--
-- So a teacher may now hold up to two explanations of a question: one written (no video) and one video (a video,
-- normally with nothing written). The one-per-question rule of 0024 becomes one of each. An explanation made before
-- this that holds both stays as it is: it counts as the teacher's video one, and the studio keeps editing it as before.

drop index if exists public.solutions_one_authored_per_question;

create unique index if not exists solutions_one_written_per_question
  on public.solutions(author_id, question_id)
  where kind = 'authored' and author_id is not null and question_id is not null and video_url is null;

create unique index if not exists solutions_one_video_per_question
  on public.solutions(author_id, question_id)
  where kind = 'authored' and author_id is not null and question_id is not null and video_url is not null;
