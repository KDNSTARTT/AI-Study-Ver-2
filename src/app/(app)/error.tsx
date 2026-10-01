"use client";

import { ArrowClockwise, WarningCircle } from "@phosphor-icons/react/dist/ssr";
import { useTranslations } from "next-intl";

export default function AppError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("common");

  return (
    <div className="card mt-4 flex flex-col items-center gap-3 py-14 text-center">
      <span className="bg-red-soft text-red flex size-14 items-center justify-center rounded-full">
        <WarningCircle size={28} weight="fill" aria-hidden />
      </span>
      <h2 className="font-display text-ink text-[18px] font-bold">{t("error")}</h2>
      <button type="button" onClick={reset} className="btn btn-primary mt-1">
        <ArrowClockwise size={16} aria-hidden />
        {t("retry")}
      </button>
    </div>
  );
}
