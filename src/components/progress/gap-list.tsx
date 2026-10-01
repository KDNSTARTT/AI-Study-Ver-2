import { getTranslations } from "next-intl/server";

import SectionCard from "@/components/ui/section-card";
import { daysUntil } from "@/lib/dates";
import type { KnowledgeGap } from "@/lib/types";

const SEVERITY_CLASS: Record<KnowledgeGap["severity"], string> = {
  high: "bg-red-soft text-red",
  medium: "bg-amber-soft text-amber",
  low: "bg-surface-2 text-muted",
};

const SEVERITY_KEY: Record<KnowledgeGap["severity"], string> = {
  high: "gapHigh",
  medium: "gapMedium",
  low: "gapLow",
};

export default async function GapList({
  gaps,
  className,
}: {
  gaps: KnowledgeGap[];
  className?: string;
}) {
  const t = await getTranslations("progress");

  return (
    <SectionCard title={t("gapsTitle")} className={className}>
      <div className="flex flex-col">
        {gaps.map((gap) => (
          <div
            key={gap.id}
            className="border-border flex items-center justify-between gap-3 border-b border-dashed py-3 last:border-b-0"
          >
            <div className="min-w-0">
              <div className="text-ink truncate text-[14px] font-extrabold">{gap.topic}</div>
              <div className="text-muted mt-0.5 text-[12px] font-semibold">
                {t("lastSeen", { count: -daysUntil(gap.lastSeenAt) })}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span
                className={`font-display rounded-full px-2.5 py-1 text-[12px] font-bold ${
                  gap.accuracyPct < 50 ? "text-red" : "text-ink-2"
                } bg-surface-2`}
              >
                {gap.accuracyPct}%
              </span>
              <span
                className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold ${SEVERITY_CLASS[gap.severity]}`}
              >
                {t(SEVERITY_KEY[gap.severity])}
              </span>
            </div>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}
