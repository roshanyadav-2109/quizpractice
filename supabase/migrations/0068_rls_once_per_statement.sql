-- Row-level security: who the caller is, decided once per statement instead of once per row ----------------------------
--
-- Many policies called auth.uid(), public.is_staff(), public.is_admin() or public.is_teacher() bare. Each of those gives
-- the same answer for every row of a statement (who is asking, and their role), but called bare Postgres runs it again
-- for every row it checks: the role functions are SECURITY DEFINER lookups in profiles, so a student's read of the paper
-- list (2,394 sets) made thousands of them. In the load test of 2026-10-26 the dashboard's paper list spent most of its
-- database time on exactly that. Written ( SELECT f() AS f ), Postgres computes the answer once per statement (an
-- InitPlan) and uses it for every row: the form the newer policies (0043 on) already use, and Supabase's own advice.
--
-- Nothing else changes: every expression below is the live one with those four calls wrapped, and the same rows are
-- visible, insertable, updatable and deletable for every caller (proven on a copy of the database before this ran: the
-- rows each kind of caller sees, table by table, identical before and after). can_teach_question(...) depends on the row
-- and stays as it is. The 33 policies not listed already used this form or call none of the four.
-- Undo: the same statements with the calls bare (the expressions before this migration).

alter policy access_invites_admin_delete on public.access_invites
  using ((( SELECT public.is_admin() AS is_admin) AND (role <> 'admin'::public.user_role)));

alter policy access_invites_admin_insert on public.access_invites
  with check ((( SELECT public.is_admin() AS is_admin) AND (role <> 'admin'::public.user_role)));

alter policy access_invites_admin_read on public.access_invites
  using (( SELECT public.is_admin() AS is_admin));

alter policy access_invites_admin_update on public.access_invites
  using ((( SELECT public.is_admin() AS is_admin) AND (role <> 'admin'::public.user_role)))
  with check ((( SELECT public.is_admin() AS is_admin) AND (role <> 'admin'::public.user_role)));

alter policy answer_suggestions_delete on public.answer_suggestions
  using (((user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT public.is_staff() AS is_staff)));

alter policy answer_suggestions_insert on public.answer_suggestions
  with check ((user_id = ( SELECT auth.uid() AS uid)));

alter policy answer_suggestions_read on public.answer_suggestions
  using (((user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT public.is_staff() AS is_staff)));

alter policy answer_suggestions_update on public.answer_suggestions
  using ((user_id = ( SELECT auth.uid() AS uid)))
  with check ((user_id = ( SELECT auth.uid() AS uid)));

alter policy attempt_answers_own on public.attempt_answers
  using ((EXISTS ( SELECT 1
   FROM public.attempts a
  WHERE ((a.id = attempt_answers.attempt_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))))
  with check ((EXISTS ( SELECT 1
   FROM public.attempts a
  WHERE ((a.id = attempt_answers.attempt_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))));

alter policy attempts_admin_read on public.attempts
  using (( SELECT public.is_admin() AS is_admin));

alter policy attempts_own on public.attempts
  using ((user_id = ( SELECT auth.uid() AS uid)))
  with check ((user_id = ( SELECT auth.uid() AS uid)));

alter policy banners_read on public.banners
  using ((is_active OR ( SELECT public.is_staff() AS is_staff)));

alter policy banners_write on public.banners
  using (( SELECT public.is_staff() AS is_staff))
  with check (( SELECT public.is_staff() AS is_staff));

alter policy code_submissions_own_insert on public.code_submissions
  with check ((user_id = ( SELECT auth.uid() AS uid)));

alter policy code_submissions_own_read on public.code_submissions
  using ((user_id = ( SELECT auth.uid() AS uid)));

alter policy course_weeks_write on public.course_weeks
  using (( SELECT public.is_staff() AS is_staff))
  with check (( SELECT public.is_staff() AS is_staff));

alter policy discussions_delete on public.discussions
  using (( SELECT public.is_staff() AS is_staff));

alter policy discussions_insert on public.discussions
  with check ((user_id = ( SELECT auth.uid() AS uid)));

alter policy discussions_read on public.discussions
  using (((NOT is_deleted) OR ( SELECT public.is_staff() AS is_staff)));

alter policy discussions_update on public.discussions
  using (((user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT public.is_staff() AS is_staff)))
  with check (((user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT public.is_staff() AS is_staff)));

alter policy exam_calendar_write on public.exam_calendar
  using (( SELECT public.is_staff() AS is_staff))
  with check (( SELECT public.is_staff() AS is_staff));

alter policy exam_types_read on public.exam_types
  using ((is_active OR ( SELECT public.is_staff() AS is_staff)));

alter policy exam_types_write on public.exam_types
  using (( SELECT public.is_staff() AS is_staff))
  with check (( SELECT public.is_staff() AS is_staff));

alter policy extractions_staff on public.extractions
  using (( SELECT public.is_staff() AS is_staff))
  with check (( SELECT public.is_staff() AS is_staff));

alter policy invite_assignments_admin on public.invite_assignments
  using (( SELECT public.is_admin() AS is_admin))
  with check (( SELECT public.is_admin() AS is_admin));

alter policy learning_progress_delete on public.learning_progress
  using ((user_id = ( SELECT auth.uid() AS uid)));

alter policy learning_progress_insert on public.learning_progress
  with check ((user_id = ( SELECT auth.uid() AS uid)));

alter policy learning_progress_select on public.learning_progress
  using ((user_id = ( SELECT auth.uid() AS uid)));

alter policy learning_progress_update on public.learning_progress
  using ((user_id = ( SELECT auth.uid() AS uid)))
  with check ((user_id = ( SELECT auth.uid() AS uid)));

alter policy levels_read on public.levels
  using ((is_active OR ( SELECT public.is_staff() AS is_staff)));

alter policy levels_write on public.levels
  using (( SELECT public.is_staff() AS is_staff))
  with check (( SELECT public.is_staff() AS is_staff));

alter policy media_staff on public.media_assets
  using (( SELECT public.is_staff() AS is_staff))
  with check (( SELECT public.is_staff() AS is_staff));

alter policy profiles_insert_self on public.profiles
  with check ((id = ( SELECT auth.uid() AS uid)));

alter policy profiles_update_self on public.profiles
  using ((id = ( SELECT auth.uid() AS uid)))
  with check ((id = ( SELECT auth.uid() AS uid)));

alter policy programs_read on public.programs
  using ((is_active OR ( SELECT public.is_staff() AS is_staff)));

alter policy programs_write on public.programs
  using (( SELECT public.is_staff() AS is_staff))
  with check (( SELECT public.is_staff() AS is_staff));

alter policy options_write on public.question_options
  using (( SELECT public.is_staff() AS is_staff))
  with check (( SELECT public.is_staff() AS is_staff));

alter policy papers_read on public.question_papers
  using (((status = 'published'::public.content_status) OR ( SELECT public.is_staff() AS is_staff)));

alter policy papers_write on public.question_papers
  using (( SELECT public.is_staff() AS is_staff))
  with check (( SELECT public.is_staff() AS is_staff));

alter policy question_reviews_insert on public.question_reviews
  with check ((user_id = ( SELECT auth.uid() AS uid)));

alter policy question_reviews_read on public.question_reviews
  using ((user_id = ( SELECT auth.uid() AS uid)));

alter policy sets_read on public.question_sets
  using ((( SELECT public.is_staff() AS is_staff) OR (EXISTS ( SELECT 1
   FROM public.question_papers p
  WHERE ((p.id = question_sets.paper_id) AND (p.status = 'published'::public.content_status))))));

alter policy sets_write on public.question_sets
  using (( SELECT public.is_staff() AS is_staff))
  with check (( SELECT public.is_staff() AS is_staff));

alter policy question_weeks_write on public.question_weeks
  using (( SELECT public.is_staff() AS is_staff))
  with check (( SELECT public.is_staff() AS is_staff));

alter policy questions_write on public.questions
  using (( SELECT public.is_staff() AS is_staff))
  with check (( SELECT public.is_staff() AS is_staff));

alter policy reports_insert on public.reports
  with check (((user_id = ( SELECT auth.uid() AS uid)) OR (user_id IS NULL)));

alter policy reports_update on public.reports
  using (( SELECT public.is_staff() AS is_staff))
  with check (( SELECT public.is_staff() AS is_staff));

alter policy solution_votes_delete on public.solution_votes
  using ((user_id = ( SELECT auth.uid() AS uid)));

alter policy solution_votes_insert on public.solution_votes
  with check ((user_id = ( SELECT auth.uid() AS uid)));

alter policy subject_levels_write on public.subject_levels
  using (( SELECT public.is_staff() AS is_staff))
  with check (( SELECT public.is_staff() AS is_staff));

alter policy subjects_read on public.subjects
  using ((is_active OR ( SELECT public.is_staff() AS is_staff)));

alter policy subjects_write on public.subjects
  using (( SELECT public.is_staff() AS is_staff))
  with check (( SELECT public.is_staff() AS is_staff));
