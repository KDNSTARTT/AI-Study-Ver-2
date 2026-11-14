-- AI Study — 0006_outcome_value_guards.sql (security audit run 1, lead 1)
-- Apply like 0003/0004: Supabase Dashboard → SQL editor → paste → Run.
--
-- Audit lead "append-only-insert-grants-accept-user-authored-values": the 0002
-- grants give every signed-in user direct PostgREST INSERT on the three
-- outcome tables, and their insert policies only bind user_id, so a user
-- could mint xp_ledger rows (amount 999999), arbitrary study_sessions
-- minutes, or a perfect quiz_attempt straight through the REST API, bypassing
-- every server action. xpTotals, the streak, weekly hours, accuracy and
-- mastery all sum these tables, so a forged row counts immediately.
--
-- The app's own writes run through the same authenticated role, so the grants
-- must stay; what closes the hole is binding the VALUES at the database
-- boundary to the exact invariants the server actions enforce:
--   xp_ledger.amount  = XP_PER_SESSION_KIND (src/lib/gamification.ts)
--   study_sessions.minutes = the 1..120 clamp (src/lib/sessions.ts)
--   quiz_attempts     = server-side scoring (src/lib/actions/quiz.ts:
--     score_pct 0..100, total_count >= 1 because the quiz zod schema is
--     min(1), correct_count never exceeds total_count)
--
-- NOT VALID skips validating pre-existing rows (every new write is checked);
-- run `alter table ... validate constraint ...` later after reviewing legacy
-- data, like 0003. The XP amounts are product constants (user-confirmed
-- 2026-10-05): changing one is a product change that needs a matching
-- migration here, so the constraint and gamification.ts stay in sync.
--
-- Residual, accepted for now: a direct REST insert with legitimate-shaped
-- values (a 10 XP lesson row, a real 100% attempt) is indistinguishable from
-- an app write at this boundary, and frequency stays unbounded; that is the
-- same surface the actions themselves expose (no per-user quotas by design).

alter table public.xp_ledger
  add constraint xp_ledger_source_allowed
    check (source in ('lesson', 'flashcards', 'quiz', 'review', 'minigame')) not valid,
  add constraint xp_ledger_amount_matches_source
    check (
      amount = case source
        when 'lesson' then 10
        when 'flashcards' then 30
        when 'quiz' then 20
        when 'review' then 10
        when 'minigame' then 15
      end
    ) not valid;

alter table public.study_sessions
  add constraint study_sessions_minutes_clamped
    check (minutes between 1 and 120) not valid;

alter table public.quiz_attempts
  add constraint quiz_attempt_counts_consistent
    check (
      score_pct >= 0 and score_pct <= 100
      and total_count between 1 and 1000
      and correct_count >= 0
      and correct_count <= total_count
    ) not valid;
