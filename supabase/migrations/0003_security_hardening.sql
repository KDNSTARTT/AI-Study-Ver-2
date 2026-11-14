-- AI Study — 0003_security_hardening.sql (hardening mini-phase, Batch 1)
-- Apply like 0001/0002: Supabase Dashboard → SQL editor → paste → Run.
-- Covers audit findings F8 (material_analyses uniqueness) and F3 (length CHECKs).

-- ============================================================ material_analyses (F8)

-- upsertAnalysis was select-then-insert: two concurrent analyze calls could
-- both see "no row" and insert twice, after which every later maybeSingle()
-- on that material fails for good. Collapse any existing duplicates (keep the
-- latest generated_at, tie-break on id) before making one-row-per-material a
-- database guarantee the provider's .upsert() can rely on.
delete from public.material_analyses a
using public.material_analyses b
where a.material_id = b.material_id
  and (a.generated_at, a.id) < (b.generated_at, b.id);

create unique index material_analyses_material_id_uniq
  on public.material_analyses (material_id);

-- ============================================================ length caps (F3)

-- Defense in depth for direct REST inserts, which bypass the action-level
-- slices: generous ceilings that stop multi-megabyte payloads. NOT VALID skips
-- validating pre-cap rows (every new write is checked); run
-- `alter table ... validate constraint ...` later after reviewing legacy data.
-- The tighter product caps live in the actions: paste text 200k, name 120,
-- goal 2k. The jsonb columns (sections, questions, topics) are bounded by the
-- zod caps in src/lib/ai/schemas.ts at every write path.
alter table public.courses
  add constraint courses_name_max_len check (char_length(name) <= 2000) not valid,
  add constraint courses_goal_max_len check (char_length(goal) <= 10000) not valid;

alter table public.materials
  add constraint materials_raw_text_max_len
    check (raw_text is null or char_length(raw_text) <= 1000000) not valid;
