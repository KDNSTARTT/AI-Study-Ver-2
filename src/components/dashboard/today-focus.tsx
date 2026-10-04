import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ArrowRight, Play, Target } from "@phosphor-icons/react/dist/ssr";

import { EmptyState } from "@/components/ui/state-blocks";
import type { DashboardData } from "@/lib/types";

export default async function TodayFocus({
  focus,
  className,
}: {
  focus: DashboardData["todayFocus"];
  className?: string;
}) {
  const t = await getTranslations("dashboard");

  return (
    <section
      className={`border border-[#DCCBB4] rounded-[var(--r-card)] bg-[linear-gradient(150deg,#FAE9DB_0%,#FDF6EC_55%,#FCF3E2_100%)] p-2 shadow-[var(--shadow-card)] ${className ?? ""}`}
    >
      <div className="flex h-full flex-col rounded-[var(--r-core)] bg-white/85 px-6 py-[22px] shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]">
        <div className="text-primary text-[11px] font-extrabold uppercase tracking-[1px]">
          {t("focusKicker")}
        </div>
        {focus.primary ? (
          <>
            <h2 className="font-display text-ink mt-1.5 text-[22px] leading-snug font-bold">
              {t(`${focus.primary.key}Title`, focus.primary.values)}
            </h2>
            <p className="text-ink-2 mt-1 text-[13.5px] font-semibold">
              {t(`${focus.primary.key}Detail`, focus.primary.values)}
            </p>
          </>
        ) : (
          <EmptyState
            title={t("focusEmptyTitle")}
            hint={t("focusEmptyHint")}
            icon={<Target size={26} aria-hidden />}
            className="mt-1.5"
          />
        )}

        <div className="mt-4 mb-[18px] flex flex-wrap gap-2.5">
          {focus.stats.map((stat) => (
            <div
              key={stat.key}
              className="bg-surface-2 min-w-[132px] flex-1 rounded-[var(--r-btn)] px-3.5 py-2.5 shadow-[inset_0_-2px_0_rgba(42,33,25,0.05),inset_0_1px_0_rgba(255,255,255,0.8)]"
            >
              <div className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
                {t(`${stat.key}Label`, stat.values)}
              </div>
              <div
                className={`font-display mt-0.5 text-[16px] font-bold ${stat.warn ? "text-red" : "text-ink"}`}
              >
                {t(`${stat.key}Value`, stat.values)}
              </div>
            </div>
          ))}
        </div>

        <div className="mb-[18px] flex flex-wrap gap-2">
          {focus.alternatives.map((alt) => (
            <Link
              key={alt.href}
              href={alt.href}
              title={t(`${alt.key}Meta`, alt.values)}
              className="focus-visible:ring-primary-soft border-border text-ink-2 hover:border-primary hover:text-primary inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-dashed px-3 py-[5px] text-[12.5px] font-extrabold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px]"
            >
              {t(`${alt.key}Title`, alt.values)}
            </Link>
          ))}
        </div>

        {focus.primary && (
          <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
            <Link href={focus.primary.href} className="btn btn-primary">
              <Play size={17} weight="fill" aria-hidden />
              {t("startCta")}
            </Link>
            <Link
              href="/review"
              className="text-primary hover:bg-primary-soft inline-flex items-center gap-1 rounded px-2 py-1.5 text-[13px] font-extrabold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft"
            >
              {t("otherSuggestions")}
              <ArrowRight size={14} aria-hidden />
            </Link>
            <span className="text-muted ml-auto text-[12.5px] font-bold">
              {t(`${focus.primary.key}Meta`, focus.primary.values)}
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
