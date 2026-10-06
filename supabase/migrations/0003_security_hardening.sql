-- AI Study — 0003_security_hardening.sql
-- Apply like 0001/0002: Supabase Dashboard → SQL editor → paste → Run.
-- Currently covers audit finding F8; F3 length CHECKs are appended by .

-- ============================================================ material_analyses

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
