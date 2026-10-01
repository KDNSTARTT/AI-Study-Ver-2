import type { ReactNode } from "react";

export function EmptyState({
  title,
  hint,
  icon,
  className,
}: {
  title: string;
  hint?: string;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`border-border bg-surface-2/50 flex flex-col items-center gap-1.5 rounded-[var(--r-core)] border border-dashed px-6 py-10 text-center ${className ?? ""}`}
    >
      {icon && <span className="text-muted">{icon}</span>}
      <span className="text-ink-2 text-[14px] font-extrabold">{title}</span>
      {hint && <span className="text-muted max-w-sm text-[12.5px] font-semibold">{hint}</span>}
    </div>
  );
}

/** Generic bento-shaped skeleton shown by the (app) route-level loading.tsx. */
export function ScreenSkeleton({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-label={label}
      className="mt-4 grid animate-pulse grid-cols-12 gap-[18px]"
    >
      <div className="col-span-12 h-[248px] rounded-[var(--r-card)] bg-surface-2/70 lg:col-span-9" />
      <div className="col-span-12 h-[248px] rounded-[var(--r-card)] bg-surface-2/70 md:col-span-6 lg:col-span-3" />
      <div className="col-span-12 h-[190px] rounded-[var(--r-card)] bg-surface-2/70 md:col-span-6 lg:col-span-3" />
      <div className="col-span-12 h-[190px] rounded-[var(--r-card)] bg-surface-2/70 md:col-span-6 lg:col-span-3" />
      <div className="col-span-12 h-[230px] rounded-[var(--r-card)] bg-surface-2/70 md:col-span-6 lg:col-span-6" />
      <div className="col-span-12 h-[230px] rounded-[var(--r-card)] bg-surface-2/70 md:col-span-6 lg:col-span-3" />
    </div>
  );
}
