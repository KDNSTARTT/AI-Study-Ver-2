-- AI Study — 0002_grants.sql (Phase 2)
-- Fix for Supabase's database-hardening change: new projects no longer grant
-- table privileges to anon/authenticated by default, so every query failed
-- with 42501 ("GRANT SELECT ON public..."). RLS still scopes every row to its
-- owner; these grants only enable the role to touch the tables at all.
--
-- anon gets nothing (every table requires a signed-in user).
-- Append-only tables (quiz_attempts, study_sessions, xp_ledger) get
-- select + insert only, matching their policy set.

-- profiles: rows are created by the handle_new_user trigger, so no insert grant
grant select, update on public.profiles to authenticated;

grant select, insert, update, delete on public.courses to authenticated;
grant select, insert, update, delete on public.materials to authenticated;
grant select, insert, update, delete on public.material_analyses to authenticated;
grant select, insert, update, delete on public.lessons to authenticated;
grant select, insert, update, delete on public.flashcards to authenticated;
grant select, insert, update, delete on public.quizzes to authenticated;
grant select, insert, update, delete on public.knowledge_gaps to authenticated;
grant select, insert, update, delete on public.tasks to authenticated;
grant select, insert, update, delete on public.study_plan_entries to authenticated;

grant select, insert on public.quiz_attempts to authenticated;
grant select, insert on public.study_sessions to authenticated;
grant select, insert on public.xp_ledger to authenticated;
