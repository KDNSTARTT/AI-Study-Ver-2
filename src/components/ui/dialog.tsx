"use client";

import { useTranslations } from "next-intl";
import { X } from "@phosphor-icons/react/dist/ssr";
import { useEffect, useId, useRef, type ReactNode } from "react";

// Native <dialog> with showModal: focus trap, Escape to close and the top
// layer come for free. The dimmed backdrop uses the ink token at 45%.
export default function Dialog({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const t = useTranslations("common");

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === ref.current) ref.current?.close();
      }}
      aria-labelledby={headingId}
      className="m-auto w-[min(520px,calc(100vw-40px))] rounded-[var(--r-card)] bg-transparent p-0 shadow-none backdrop:bg-[rgba(42,33,25,0.45)]"
    >
      <div className="bg-surface border-border flex flex-col gap-4 rounded-[var(--r-card)] border p-6 shadow-[var(--shadow-card)]">
        <div className="flex items-center justify-between gap-3">
          <h2 id={headingId} className="font-display text-ink text-[18px] font-bold">
            {title}
          </h2>
          <button
            type="button"
            onClick={() => ref.current?.close()}
            aria-label={t("close")}
            className="text-muted hover:bg-surface-2 hover:text-ink flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft"
          >
            <X size={16} aria-hidden />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
