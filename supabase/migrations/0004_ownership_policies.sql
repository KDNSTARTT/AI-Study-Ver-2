-- AI Study — 0004_ownership_policies.sql (hardening mini-phase, Batch 2 / T7)
-- Apply like 0003: Supabase Dashboard → SQL editor → paste → Run.
-- (Separate file because 0003 is already applied to the live project.)
--
-- Audit F2: materials.course_id and study_sessions.course_id are caller-
-- supplied, and the user_id-only policies let a signed-in user attach their
-- rows to ANOTHER user's course (cross-tenant integrity pollution; reads stay
-- RLS-scoped, so nothing leaks). These policies additionally require the
-- parent course to belong to the caller. quiz_attempts.course_id is derived
-- server-side from the quiz row and needs no extra check; lessons, flashcards
-- and quizzes insert a course_id derived from an RLS-scoped material read.

drop policy "materials_insert_own" on public.materials;
create policy "materials_insert_own" on public.materials
  for insert to authenticated with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.courses c
      where c.id = course_id and c.user_id = auth.uid()
    )
  );

-- course_id is nullable here (a review or minigame round may have no course),
-- so a null passes without the ownership probe.
drop policy "study_sessions_insert_own" on public.study_sessions;
create policy "study_sessions_insert_own" on public.study_sessions
  for insert to authenticated with check (
    user_id = auth.uid()
    and (
      course_id is null
      or exists (
        select 1 from public.courses c
        where c.id = course_id and c.user_id = auth.uid()
      )
    )
  );
