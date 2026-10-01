import { getTranslations } from "next-intl/server";
import { Check } from "@phosphor-icons/react/dist/ssr";

import SectionCard from "@/components/ui/section-card";
import type { DashboardData } from "@/lib/types";

export default async function ProgressRing({
  completion,
  className,
}: {
  completion: DashboardData["completion"];
  className?: string;
}) {
  const t = await getTranslations("dashboard");
  const onTrack = completion.pct >= 60;

  return (
    <SectionCard title={t("progressTitle")} className={className}>
      <div className="flex items-center gap-3.5">
        <div
          role="img"
          aria-label={`${completion.pct}%`}
          className="grid size-[82px] shrink-0 place-items-center rounded-full shadow-[inset_0_-3px_0_rgba(42,33,25,0.05)]"
          style={{
            backgroundImage: `conic-gradient(var(--primary) 0 ${completion.pct}%, var(--surface-2) ${completion.pct}% 100%)`,
          }}
        >
          <div className="font-display grid size-[60px] place-items-center rounded-full bg-surface text-[16.5px] font-bold shadow-[0_2px_8px_rgba(42,33,25,0.1)]">
            {completion.pct}%
          </div>
        </div>
        <div className="min-w-0">
          <div className="font-display text-[15.5px] font-bold">
            {t("weeklyPlanHours", { done: completion.doneHours, planned: completion.plannedHours })}
          </div>
          <div className="text-muted text-[12.5px] font-semibold">{t("weeklyPlanLabel")}</div>
          <span
            className={`mt-2 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-extrabold ${
              onTrack ? "bg-green-soft text-green" : "bg-surface-2 text-muted"
            }`}
          >
            {onTrack && <Check size={13} weight="bold" aria-hidden />}
            {onTrack ? t("onTrack") : t("behind")}
          </span>
        </div>
      </div>
    </SectionCard>
  );
}
