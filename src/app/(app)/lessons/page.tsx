import { BookOpenText } from "@phosphor-icons/react/dist/ssr";
import { getTranslations } from "next-intl/server";
import Link from "next/link";

import PageHeader from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/state-blocks";
import { getDataProvider } from "@/lib/data-provider";
import type { Course, Lesson } from "@/lib/types";

export default async function LessonsPage() {
  const provider = getDataProvider();
  const [courses, t, tCommon] = await Promise.all([
    provider.getCourses(),
    getTranslations("lessons"),
    getTranslations("common"),
  ]);

  const details = await Promise.all(
    courses.map((course) => provider.getCourse(course.id).catch(() => null)),
  );
  const rows = details
    .flatMap((detail): { lesson: Lesson; course: Course }[] =>
      detail ? detail.lessons.map((lesson) => ({ lesson, course: detail.course })) : [],
    )
    .sort((a, b) => b.lesson.createdAt.localeCompare(a.lesson.createdAt));

  return (
    <div className="mx-auto max-w-[860px]">
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        count={t("count", { count: rows.length })}
      />
      <section className="card mt-4">
        {rows.length === 0 ? (
          <EmptyState
            title={t("empty")}
            hint={t("emptyHint")}
            icon={<BookOpenText size={26} aria-hidden />}
          />
        ) : (
          <div className="flex flex-col">
            {rows.map(({ lesson, course }) => (
              <Link
                key={lesson.id}
                href={`/lessons/${lesson.id}`}
                className="group focus-visible:ring-primary-soft -mx-2 flex items-start gap-3 rounded-[var(--r-btn)] px-2 py-3 transition-colors duration-150 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-[3.5px]"
              >
                <span className="bg-primary-soft text-primary mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-[var(--r-btn)]">
                  <BookOpenText size={19} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="text-ink block truncate text-[14px] font-extrabold">
                    {lesson.title}
                  </span>
                  <span className="text-muted mt-0.5 block truncate text-[12.5px] font-semibold">
                    {lesson.summary}
                  </span>
                  <span className="text-muted mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11.5px] font-bold">
                    <span className="bg-surface-2 rounded-full px-2.5 py-0.5">
                      {course.name}
                    </span>
                    <span>{tCommon("minutes", { count: lesson.estimatedMinutes })}</span>
                    <span>{t("cardCount", { count: lesson.flashcardCount })}</span>
                  </span>
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
