import { useTranslations } from "next-intl";

// Temporary placeholder for screens built in later Phase 1 tasks.
export default function StubScreen({ titleKey }: { titleKey: string }) {
  const t = useTranslations("nav");
  const tCommon = useTranslations("common");
  return (
    <div className="bg-surface border-border mt-4 flex flex-col items-center gap-2 rounded-[var(--r-card)] border px-6 py-16 text-center shadow-[var(--shadow-card)]">
      <span className="font-display text-ink text-[22px] font-bold">{t(titleKey)}</span>
      <span className="text-muted max-w-md text-[13.5px]">{tCommon("screenStub")}</span>
    </div>
  );
}
