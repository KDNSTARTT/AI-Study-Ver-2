import { getTranslations } from "next-intl/server";

import SectionCard from "@/components/ui/section-card";
import type { CourseProgress } from "@/lib/types";

const FILL_CLASS: Record<CourseProgress["color"], string> = {
  primary: "bg-primary",
  amber: "bg-amber",
  green: "bg-green",
};

export default async function MasteryBars({
  mastery,
  className,
}: {
  mastery: CourseProgress[];
  className?: string;
}) {
  const t = await getTranslations("progress");

  return (
    <SectionCard title={t("masteryTitle")} className={className}>
      <div className="flex flex-col gap-3.5">
        {mastery.map((course) => (
          <div key={course.courseId}>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-ink truncate text-[13.5px] font-extrabold">{course.name}</span>
              <span className="font-display text-muted text-[13px] font-bold">
                {course.percent}%
              </span>
            </div>
            <div className="bg-surface-2 h-2.5 overflow-hidden rounded-full">
              <div
                className={`h-full rounded-full ${FILL_CLASS[course.color]}`}
                style={{ width: `${course.percent}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}
