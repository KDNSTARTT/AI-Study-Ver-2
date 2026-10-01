"use client";

import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import { Globe } from "@phosphor-icons/react/dist/ssr";

import { switchLocale } from "@/i18n/actions";

const OPTIONS = [
  { code: "vi", labelKey: "langVi" },
  { code: "en", labelKey: "langEn" },
] as const;

export default function LanguageSwitcher() {
  const locale = useLocale();
  const t = useTranslations("topbar");
  const [pending, startTransition] = useTransition();

  return (
    <div
      role="group"
      aria-label={t("language")}
      className="border-border bg-surface flex items-center gap-0.5 rounded-full border p-1"
    >
      <Globe size={15} weight="light" aria-hidden className="text-muted mx-1.5" />
      {OPTIONS.map(({ code, labelKey }) => {
        const active = locale === code;
        return (
          <button
            key={code}
            type="button"
            disabled={pending}
            aria-pressed={active}
            onClick={() => startTransition(() => switchLocale(code))}
            className={`focus-visible:ring-primary-soft cursor-pointer rounded-full px-2.5 py-1 text-[11.5px] font-extrabold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] disabled:opacity-60 ${
              active ? "bg-primary-soft text-primary" : "text-muted hover:text-ink"
            }`}
          >
            {t(labelKey)}
          </button>
        );
      })}
    </div>
  );
}
