import { Books } from "@phosphor-icons/react/dist/ssr";
import { getTranslations } from "next-intl/server";

import AddCourseForm from "@/components/courses/add-course-form";
import CourseCard from "@/components/courses/course-card";
import PageHeader from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/state-blocks";
import { getSessionProvider } from "@/lib/session-profile";

export default async function CoursesPage() {
  const [courses, t] = await Promise.all([
    getSessionProvider().getCourses(),
    getTranslations("courses"),
  ]);
  const renderedAt = new Date().getTime();

  return (
    <div>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        count={t("count", { count: courses.length })}
        action={<AddCourseForm inDialog />}
      />
      {courses.length === 0 ? (
        <section className="card">
          <EmptyState title={t("emptyCourses")} hint={t("emptyCoursesHint")} icon={<Books size={26} aria-hidden />} />
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-[18px] md:grid-cols-2 xl:grid-cols-3">
          {courses.map((course) => (
            <CourseCard key={course.id} course={course} renderedAt={renderedAt} />
          ))}
        </div>
      )}
    </div>
  );
}
