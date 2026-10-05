import { getTranslations } from "next-intl/server";

import PageHeader from "@/components/ui/page-header";
import TutorChat from "@/components/tutor/tutor-chat";
import { getDataProvider } from "@/lib/data-provider";

export default async function TutorPage() {
  const [courses, t] = await Promise.all([
    getDataProvider().getCourses(),
    getTranslations("tutor"),
  ]);

  return (
    <div>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <TutorChat courses={courses.map((course) => ({ id: course.id, name: course.name }))} />
    </div>
  );
}
