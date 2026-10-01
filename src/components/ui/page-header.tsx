import type { ReactNode } from "react";

export default function PageHeader({
  title,
  subtitle,
  count,
  action,
}: {
  title: string;
  subtitle?: string;
  count?: string;
  action?: ReactNode;
}) {
  return (
    <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <div className="flex items-center gap-2.5">
          <h1 className="font-display text-ink text-[22px] leading-tight font-bold">{title}</h1>
          {count && (
            <span className="bg-surface-2 text-muted rounded-full px-2.5 py-1 text-[11.5px] font-extrabold">
              {count}
            </span>
          )}
        </div>
        {subtitle && <p className="text-muted mt-0.5 text-[13px] font-semibold">{subtitle}</p>}
      </div>
      {action && <div className="flex flex-wrap items-center gap-2">{action}</div>}
    </header>
  );
}
