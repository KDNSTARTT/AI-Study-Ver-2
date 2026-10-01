import MaterialsBoard from "@/components/materials/materials-board";
import { getDataProvider } from "@/lib/data-provider";

export default async function MaterialsPage() {
  const provider = getDataProvider();
  const [materials, courses] = await Promise.all([provider.getMaterials(), provider.getCourses()]);

  return <MaterialsBoard materials={materials} courses={courses} />;
}
