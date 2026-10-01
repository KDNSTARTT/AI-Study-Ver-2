import { getTranslations } from "next-intl/server";
import { Flame } from "@phosphor-icons/react/dist/ssr";

import type { DayHours } from "@/lib/types";

export default async function StreakCard({
  streak,
  weeklyHours,
  className,
}: {
  streak: { current: number; longest: number };
  weeklyHours: DayHours[];
  className?: string;
}) {
  const t = await getTranslations("dashboard");

  return (
    <section
      className={`border border-[#F2D8D0] rounded-[var(--r-card)] bg-[linear-gradient(160deg,#FBE9E4_0%,#FDF6F0_100%)] px-[22px] py-5 shadow-[var(--shadow-card)] ${className ?? ""}`}
    >
      <div className="mb-3 flex items-center gap-2.5">
        <span className="bg-red-soft text-red grid size-10 shrink-0 place-items-center rounded-[var(--r-btn)] shadow-[inset_0_-2px_0_rgba(196,58,33,0.12),inset_0_1px_0_rgba(255,255,255,0.8)]">
          <Flame size={22} weight="fill" aria-hidden />
        </span>
        <div className="min-w-0">
          <div className="font-display text-ink text-[19px] leading-tight font-extrabold">
            {t("streakTitle")} · {streak.current}
          </div>
          <div className="text-muted text-[12.5px] font-semibold">
            {t("streakLongest", { count: streak.longest })}
          </div>
        </div>
      </div>

      <div className="flex gap-1.5">
        {weeklyHours.map((d, i) => {
          const isToday = i === weeklyHours.length - 1;
          const lit = d.hours > 0;
          return (
            <div key={d.date} className="flex min-w-0 flex-1 flex-col items-center gap-1">
              <div
                className={`grid h-[34px] w-full place-items-center rounded-[9px] text-[14px] font-bold ${
                  lit
                    ? "bg-primary text-white shadow-[var(--shadow-clay)]"
                    : "text-muted bg-white/75 shadow-[inset_0_-2px_0_rgba(42,33,25,0.06)]"
                } ${isToday ? "outline-ink outline-[2.5px] outline-offset-2" : ""}`}
              >
                {new Date(d.date).getDate()}
              </div>
              <span className="text-muted text-[10.5px] font-extrabold">{d.label}</span>
            </div>
          );
        })}
      </div>

      <div className="text-red mt-auto flex items-center gap-1.5 pt-3.5 text-[12.5px] font-extrabold">
        <Flame size={15} weight="fill" aria-hidden />
        {t("streakFoot")}
      </div>
    </section>
  );
}
