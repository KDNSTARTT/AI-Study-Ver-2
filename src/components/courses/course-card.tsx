import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Books, CalendarBlank, FlagBanner } from "@phosphor-icons/react/dist/ssr";

import { COURSE_SOFT_CLASS } from "@/lib/course-color";
import { daysUntil } from "@/lib/dates";
import type { Course } from "@/lib/types";

export default function CourseCard({ course }: { course: Course }) {
  const t = useTranslations("courses");
  const locale = useLocale();
  const daysLeft = daysUntil(course.examDate);
  const examSoon = daysLeft <= 7;

  const examDate = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }).format(
    new Date(course.examDate),
  );

  return (
    <Link
      href={`/courses/${course.id}`}
      className="card group focus-visible:ring-primary-soft flex cursor-pointer flex-col gap-3 transition-transform duration-200 hover:-translate-y-[2px] active:translate-y-0 focus-visible:outline-none focus-visible:ring-[3.5px]"
    >
      <div className="flex items-start justify-between gap-2">
        <span
          className={`flex size-10 items-center justify-center rounded-[var(--r-btn)] ${COURSE_SOFT_CLASS[course.color]}`}
        >
          <Books size={20} weight="fill" aria-hidden />
        </span>
        {course.code && (
          <span className="bg-surface-2 text-muted rounded-full px-2.5 py-1 text-[11.5px] font-extrabold">
            {course.code}
          </span>
        )}
      </div>

      <div>
        <h2 className="font-display text-ink text-[16.5px] leading-snug font-bold">
          {course.name}
        </h2>
        {course.goal && (
          <p className="text-ink-2 mt-1 flex items-start gap-1.5 text-[13px] font-bold">
            <FlagBanner size={15} className="text-primary mt-0.5 shrink-0" aria-hidden />
            <span className="min-w-0">{course.goal}</span>
          </p>
        )}
      </div>

      <div className="border-border mt-auto flex items-center justify-between gap-2 border-t border-dashed pt-3">
        <span className="text-ink-2 inline-flex items-center gap-1.5 text-[12.5px] font-bold">
          <CalendarBlank size={14} aria-hidden />
          {examDate}
        </span>
        <span
          className={`font-display rounded-full px-2.5 py-0.5 text-[12px] font-bold ${
            examSoon ? "bg-red-soft text-red" : "bg-surface-2 text-muted"
          }`}
        >
          {t("daysLeft", { count: daysLeft })}
        </span>
      </div>
    </Link>
  );
}
