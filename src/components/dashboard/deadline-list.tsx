import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ArrowRight } from "@phosphor-icons/react/dist/ssr";

import SectionCard from "@/components/ui/section-card";
import { DASHBOARD_DEADLINE_WINDOW_DAYS } from "@/lib/milestones";
import type { DeadlineItem } from "@/lib/types";

function urgencyClass(daysLeft: number): string {
  if (daysLeft <= 2) return "text-red";
  if (daysLeft <= 5) return "text-amber";
  return "text-muted";
}

export default async function DeadlineList({
  deadlines,
  className,
}: {
  deadlines: DeadlineItem[];
  className?: string;
}) {
  const t = await getTranslations("dashboard");
  const tCommon = await getTranslations("common");
  const tCourses = await getTranslations("courses");

  return (
    <SectionCard
      title={t("deadlinesTitle")}
      action={
        <span className="bg-surface-2 text-muted rounded-full px-2.5 py-1 text-[11.5px] font-extrabold">
          {t("deadlineWindow", { count: DASHBOARD_DEADLINE_WINDOW_DAYS })}
        </span>
      }
      className={className}
    >
      <ul className="flex flex-col">
        {deadlines.map((d) => (
          <li
            key={d.id}
            className="border-border flex items-baseline justify-between gap-2 border-b border-dashed py-2.5 last:border-b-0"
          >
            <div className="min-w-0">
              <div className="text-ink truncate text-[14px] font-extrabold">
                {d.kind === "exam" && d.defaultMilestone
                  ? t("examDeadlineTitle", { code: d.courseCode ?? d.title })
                  : d.title}
              </div>
              <div className="text-muted mt-0.5 truncate text-[12.5px] font-semibold">
                {d.courseName}
              </div>
            </div>
            <span
              className={`font-display text-[13px] font-bold whitespace-nowrap ${urgencyClass(d.daysLeft)}`}
            >
              {d.kind === "exam" && d.daysLeft === 0
                ? tCourses("milestoneToday")
                : d.daysLeft < 0 ? t("overdue") : t("daysLeft", { count: d.daysLeft })}
            </span>
          </li>
        ))}
      </ul>
      <Link
        href="/tasks"
        className="text-primary hover:bg-primary-soft mt-2.5 inline-flex w-fit items-center gap-1 rounded px-1 py-0.5 text-[13px] font-extrabold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft"
      >
        {tCommon("seeAll")}
        <ArrowRight size={14} aria-hidden />
      </Link>
    </SectionCard>
  );
}
