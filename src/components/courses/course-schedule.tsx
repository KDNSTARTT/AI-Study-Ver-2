"use client";

import { CalendarBlank } from "@phosphor-icons/react/dist/ssr";
import { useLocale, useTranslations } from "next-intl";
import { milestoneDaysLeft, upcomingMilestone } from "@/lib/milestones";
import type { CourseMilestone } from "@/lib/types";
import { useScheduleClock } from "./schedule-clock";

export function formatMilestone(milestone: CourseMilestone, locale: string, timeZone: string) {
  if (milestone.calendarDay) {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" })
      .format(new Date(milestone.calendarDay));
  }
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone })
    .format(new Date(milestone.dueAt));
}

export function MilestoneStatus({ milestone, now, timeZone }: { milestone: CourseMilestone; now: Date; timeZone: string }) {
  const t = useTranslations("courses");
  const complete = Date.parse(milestone.dueAt) <= now.getTime();
  const days = milestoneDaysLeft(milestone, now, timeZone);
  return (
    <span className={`font-display shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-bold ${
      complete ? "bg-green-soft text-green" : days <= 7 ? "bg-red-soft text-red" : "bg-surface-2 text-muted"
    }`}>
      {complete ? t("milestoneCompleted") : days === 0 ? t("milestoneToday") : t("daysLeft", { count: days })}
    </span>
  );
}

export default function CourseSchedule({ milestones, renderedAt }: { milestones: CourseMilestone[]; renderedAt: number }) {
  const t = useTranslations("courses");
  const locale = useLocale();
  const { now, timeZone } = useScheduleClock(milestones, renderedAt);
  const next = upcomingMilestone(milestones, now);
  return (
    <div className="border-border mt-auto flex items-center justify-between gap-2 border-t border-dashed pt-3">
      <div className="text-ink-2 flex min-w-0 items-start gap-1.5 text-[12.5px] font-bold">
        <CalendarBlank size={14} className="mt-0.5 shrink-0" aria-hidden />
        {next ? (
          <span className="min-w-0">
            <span className="block truncate">{next.name ?? t("defaultMilestone")}</span>
            <time dateTime={next.calendarDay ?? next.dueAt} className="text-muted">{formatMilestone(next, locale, timeZone)}</time>
          </span>
        ) : milestones.length ? t("milestoneCompleted") : t("noSchedule")}
      </div>
      {next && <MilestoneStatus milestone={next} now={now} timeZone={timeZone} />}
    </div>
  );
}
