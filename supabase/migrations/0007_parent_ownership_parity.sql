-- AI Study — 0007_parent_ownership_parity.sql (security audit run 1, lead 2)
-- Apply like 0003/0004: Supabase Dashboard → SQL editor → paste → Run.
--
-- Audit lead "parent-ownership-parity-gap-knowledge-gaps-material-analyses":
-- 0004 added parent-ownership probes to the materials and study_sessions
-- insert policies, but knowledge_gaps and material_analyses kept user_id-only
-- policies. Through direct PostgREST a user could attach their row to ANOTHER
-- user's parent row: knowledge_gaps.course_id and material_analyses.material_id
-- are on-delete-cascade FKs (0001), so the victim deleting the parent deletes
-- the attacker's row across the tenant boundary, and a pre-claimed material
-- uuid collides with the owner's analysis upsert on
-- material_analyses_material_id_uniq (0003), leaving the owner's upsert
-- hitting a row their RLS cannot see.
--
-- Same shape as 0004: the parent must belong to the caller. Both FK columns
-- are not null, so the probe is unconditional (unlike study_sessions). App
-- paths were already closed (analyzeMaterialAction and recomputeGaps resolve
-- the parent through RLS-scoped reads); this closes the direct-REST residual.
-- The unique index stays keyed on bare material_id: once only the owner can
-- insert, the owner's upsert can never collide with a foreign row.

drop policy "knowledge_gaps_insert_own" on public.knowledge_gaps;
create policy "knowledge_gaps_insert_own" on public.knowledge_gaps
  for insert to authenticated with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.courses c
      where c.id = course_id and c.user_id = auth.uid()
    )
  );

drop policy "material_analyses_insert_own" on public.material_analyses;
create policy "material_analyses_insert_own" on public.material_analyses
  for insert to authenticated with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.materials m
      where m.id = material_id and m.user_id = auth.uid()
    )
  );
