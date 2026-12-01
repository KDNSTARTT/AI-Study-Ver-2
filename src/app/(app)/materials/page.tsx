import MaterialsBoard from "@/components/materials/materials-board";
import MaterialCleanupNotice from "@/components/materials/material-cleanup-notice";
import { getSessionProvider } from "@/lib/session-profile";
import type { MaterialAnalysis } from "@/lib/types";

export default async function MaterialsPage() {
  const provider = getSessionProvider();
  const materialsPromise = provider.getMaterials();
  const [materials, courses, analyses, cleanupPending, lessonIds] = await Promise.all([
    materialsPromise,
    provider.getCourses(),
    provider.getMaterialAnalyses(),
    provider.hasPendingMaterialCleanup(),
    materialsPromise.then((rows) => provider.getLinkedLessonIds(rows.map((material) => material.id))),
  ]);
  const analysesByMaterial: Record<string, MaterialAnalysis> = Object.fromEntries(
    analyses.map((analysis) => [analysis.materialId, analysis]),
  );

  return (
    <>
      {cleanupPending && <MaterialCleanupNotice />}
      <MaterialsBoard materials={materials} courses={courses} analyses={analysesByMaterial} lessonIds={lessonIds} />
    </>
  );
}
