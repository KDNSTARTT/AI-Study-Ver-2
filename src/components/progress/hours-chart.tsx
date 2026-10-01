import { getTranslations } from "next-intl/server";

import SectionCard from "@/components/ui/section-card";
import type { DayHours } from "@/lib/types";

// Hand-drawn SVG bar chart, a larger sibling of the dashboard study chart.
export default async function HoursChart({
  weeklyHours,
  className,
}: {
  weeklyHours: DayHours[];
  className?: string;
}) {
  const t = await getTranslations("progress");
  const max = Math.max(...weeklyHours.map((d) => d.hours), 1);
  const total = Number(weeklyHours.reduce((s, d) => s + d.hours, 0).toFixed(1));

  const W = 440;
  const H = 190;
  const padTop = 24;
  const padBottom = 28;
  const padX = 10;
  const innerH = H - padTop - padBottom;
  const slot = (W - padX * 2) / weeklyHours.length;
  const barW = 30;

  return (
    <SectionCard title={t("hoursTitle")} className={className}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="mb-2.5 h-auto w-full"
        role="img"
        aria-label={`${t("hoursTitle")}: ${total}h`}
      >
        <line
          x1={padX}
          x2={W - padX}
          y1={H - padBottom}
          y2={H - padBottom}
          stroke="var(--border)"
          strokeWidth={1.5}
        />
        {weeklyHours.map((d, i) => {
          const isToday = i === weeklyHours.length - 1;
          const barH = d.hours === 0 ? 4 : Math.max((d.hours / max) * innerH, 6);
          const x = padX + slot * i + (slot - barW) / 2;
          const y = H - padBottom - barH;
          const cx = padX + slot * i + slot / 2;
          return (
            <g key={d.date}>
              <rect
                x={x}
                y={y}
                width={barW}
                height={barH}
                rx={9}
                fill={isToday ? "var(--primary)" : "var(--primary-soft)"}
              />
              <text
                x={cx}
                y={y - 7}
                textAnchor="middle"
                fontSize={11}
                fontWeight={700}
                fill={isToday ? "var(--primary)" : "var(--muted)"}
              >
                {d.hours}h
              </text>
              <text
                x={cx}
                y={H - 8}
                textAnchor="middle"
                fontSize={11}
                fontWeight={700}
                fill={isToday ? "var(--primary)" : "var(--muted)"}
              >
                {d.label}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="text-muted text-[12.5px] font-bold">{t("totalHours", { count: total })}</div>
    </SectionCard>
  );
}
