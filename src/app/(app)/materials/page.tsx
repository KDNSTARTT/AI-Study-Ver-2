import MaterialsBoard from "@/components/materials/materials-board";
import { getDataProvider } from "@/lib/data-provider";
import type { MaterialAnalysis } from "@/lib/types";

export default async function MaterialsPage() {
  const provider = getDataProvider();
  const [materials, courses, analyses] = await Promise.all([
    provider.getMaterials(),
    provider.getCourses(),
    provider.getMaterialAnalyses(),
  ]);
  const analysesByMaterial: Record<string, MaterialAnalysis> = Object.fromEntries(
    analyses.map((analysis) => [analysis.materialId, analysis]),
  );

  return <MaterialsBoard materials={materials} courses={courses} analyses={analysesByMaterial} />;
}
