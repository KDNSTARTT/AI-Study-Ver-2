import { useTranslations } from "next-intl";

export default function GenerateInVietnamese({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  const t = useTranslations("common");
  return (
    <label className="text-ink-2 inline-flex cursor-pointer items-center gap-2 text-[13px] font-bold has-disabled:cursor-default has-disabled:opacity-60">
      <input
        type="checkbox"
        className="accent-primary focus-visible:ring-primary-soft size-4 shrink-0 cursor-inherit focus-visible:ring-[3.5px]"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      {t("generateInVietnamese")}
    </label>
  );
}
