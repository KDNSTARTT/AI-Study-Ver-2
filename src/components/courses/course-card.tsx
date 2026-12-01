import Link from "next/link";
import { Books, FlagBanner } from "@phosphor-icons/react/dist/ssr";

import { COURSE_SOFT_CLASS } from "@/lib/course-color";
import type { Course } from "@/lib/types";
import CourseSchedule from "./course-schedule";

export default function CourseCard({ course, renderedAt }: { course: Course; renderedAt: number }) {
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

      <CourseSchedule milestones={course.milestones} renderedAt={renderedAt} />
    </Link>
  );
}
