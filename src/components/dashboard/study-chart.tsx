import { getTranslations } from "next-intl/server";

import SectionCard from "@/components/ui/section-card";
import type { DayHours } from "@/lib/types";

export default async function StudyChart({
  weeklyHours,
  className,
}: {
  weeklyHours: DayHours[];
  className?: string;
}) {
  const t = await getTranslations("dashboard");
  const max = Math.max(...weeklyHours.map((d) => d.hours), 1);
  const total = Number(weeklyHours.reduce((s, d) => s + d.hours, 0).toFixed(1));

  return (
    <SectionCard title={t("hoursTitle")} className={className}>
      <div className="mt-auto mb-2.5 flex h-[110px] items-end gap-2">
        {weeklyHours.map((d, i) => {
          const today = i === weeklyHours.length - 1;
          const heightPct = Math.max(Math.round((d.hours / max) * 100), 6);
          return (
            <div key={d.date} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
              <div
                className={`w-full max-w-[26px] rounded-t-[8px] rounded-b-[5px] transition-[height] duration-200 ${
                  today
                    ? "bg-primary shadow-[var(--shadow-clay)]"
                    : "bg-primary-soft shadow-[inset_0_-2px_0_rgba(42,33,25,0.08)]"
                }`}
                style={{ height: `${heightPct}%` }}
                title={`${d.hours}h`}
              />
              <span className={`text-[11px] font-extrabold ${today ? "text-primary" : "text-muted"}`}>
                {d.label}
              </span>
            </div>
          );
        })}
      </div>
      <div className="text-muted text-[12.5px] font-bold">{t("totalHours", { count: total })}</div>
    </SectionCard>
  );
}
