import { getTranslations } from "next-intl/server";

import SectionCard from "@/components/ui/section-card";
import type { ProgressData } from "@/lib/types";

// Hand-drawn SVG line chart for the weekly quiz accuracy trend.
export default async function AccuracyTrendChart({
  trend,
  className,
}: {
  trend: ProgressData["accuracyTrend"];
  className?: string;
}) {
  const t = await getTranslations("progress");

  const W = 440;
  const H = 190;
  const padTop = 16;
  const padBottom = 28;
  const padLeft = 30;
  const padRight = 16;
  const innerW = W - padLeft - padRight;
  const innerH = H - padTop - padBottom;

  const points = trend.map((point, i) => {
    const x = padLeft + (trend.length === 1 ? innerW / 2 : (i / (trend.length - 1)) * innerW);
    const y = padTop + innerH * (1 - point.pct / 100);
    return { ...point, x, y };
  });
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x},${p.y}`).join(" ");
  const area = `${path} L${points[points.length - 1]?.x ?? padLeft},${padTop + innerH} L${points[0]?.x ?? padLeft},${padTop + innerH} Z`;
  const last = points[points.length - 1];

  return (
    <SectionCard title={t("trendTitle")} className={className}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-label={t("trendTitle")}
      >
        {[0, 50, 100].map((pct) => {
          const y = padTop + innerH * (1 - pct / 100);
          return (
            <g key={pct}>
              <line
                x1={padLeft}
                x2={W - padRight}
                y1={y}
                y2={y}
                stroke="var(--border)"
                strokeWidth={1.5}
                strokeDasharray={pct === 0 ? undefined : "4 5"}
              />
              <text x={4} y={y + 3.5} fontSize={10} fontWeight={700} fill="var(--muted)">
                {pct}
              </text>
            </g>
          );
        })}
        <path d={area} fill="var(--primary)" opacity={0.08} />
        <path
          d={path}
          fill="none"
          stroke="var(--primary)"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {points.map((p, i) => (
          // label is MM-DD, so several same-day attempts share it — index keeps the key unique
          <g key={`${p.label}-${i}`}>
            <circle
              cx={p.x}
              cy={p.y}
              r={i === points.length - 1 ? 5.5 : 4}
              fill="var(--primary)"
              stroke="var(--surface)"
              strokeWidth={2}
            />
            <text x={p.x} y={p.y - 10} textAnchor="middle" fontSize={11} fontWeight={700} fill="var(--muted)">
              {p.pct}%
            </text>
            <text
              x={p.x}
              y={H - 8}
              textAnchor="middle"
              fontSize={11}
              fontWeight={700}
              fill={i === points.length - 1 ? "var(--primary)" : "var(--muted)"}
            >
              {p.label}
            </text>
          </g>
        ))}
        {last && (
          <circle cx={last.x} cy={last.y} r={10} fill="var(--primary)" opacity={0.18}>
            <title>{`${last.label}: ${last.pct}%`}</title>
          </circle>
        )}
      </svg>
    </SectionCard>
  );
}
