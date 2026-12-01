"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

/**
 * The Mini games course scope selector: "All courses" plus the learner's own
 * courses, carried in the URL's `course` parameter. The server resolves the
 * parameter against the session user before any content is served; a scope
 * that is not among the courses stays selected as its own option so the
 * learner can always see it and pick a way out.
 */
export default function CourseScope({
  basePath,
  scope,
  courses,
}: {
  basePath: string;
  /** The raw `course` URL value, or undefined for All courses. */
  scope?: string;
  courses: { id: string; name: string }[];
}) {
  const t = useTranslations("minigames");
  const router = useRouter();
  const unavailable = Boolean(scope) && !courses.some((course) => course.id === scope);

  return (
    <label className="flex flex-col gap-1 text-[13px] font-bold">
      {t("scopeLabel")}
      <select
        className="input max-w-xs cursor-pointer"
        value={scope ?? ""}
        onChange={(event) => {
          const value = event.target.value;
          router.push(value ? `${basePath}?course=${encodeURIComponent(value)}` : basePath);
        }}
      >
        <option value="">{t("allCourses")}</option>
        {unavailable && scope && <option value={scope}>{t("unavailableCourse")}</option>}
        {courses.map((course) => (
          <option key={course.id} value={course.id}>
            {course.name}
          </option>
        ))}
      </select>
    </label>
  );
}
