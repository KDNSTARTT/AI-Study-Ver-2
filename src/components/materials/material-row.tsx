import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  ArrowRight,
  ClipboardText,
  FileDoc,
  FilePdf,
  FileText,
  WarningCircle,
} from "@phosphor-icons/react/dist/ssr";
import type { ComponentType } from "react";
import { Fragment } from "react";

import { daysUntil } from "@/lib/dates";
import type { Material } from "@/lib/types";

const TYPE_ICON: Record<Material["type"], ComponentType<{ size?: number; className?: string }>> = {
  pdf: FilePdf,
  docx: FileDoc,
  txt: FileText,
  paste: ClipboardText,
};

const TYPE_LABEL_KEY: Record<Material["type"], string> = {
  pdf: "typePdf",
  docx: "typeDocx",
  txt: "typeTxt",
  paste: "typePaste",
};

const STATUS_CLASS: Record<Material["status"], string> = {
  pending: "bg-surface-2 text-muted",
  processing: "bg-amber-soft text-amber",
  analyzed: "bg-green-soft text-green",
  error: "bg-red-soft text-red",
};

const STATUS_LABEL_KEY: Record<Material["status"], string> = {
  pending: "statusPending",
  processing: "statusProcessing",
  analyzed: "statusAnalyzed",
  error: "statusError",
};

export default function MaterialRow({
  material,
  courseName,
  lessonHref,
}: {
  material: Material;
  courseName?: string;
  lessonHref?: string;
}) {
  const t = useTranslations("materials");
  const Icon = TYPE_ICON[material.type];

  const ago = -daysUntil(material.uploadedAt);
  const uploadedLabel =
    ago <= 0
      ? t("uploadedToday")
      : ago === 1
        ? t("uploadedYesterday")
        : t("uploadedDaysAgo", { count: ago });

  const metaParts = [
    courseName,
    t(TYPE_LABEL_KEY[material.type]),
    material.pages !== undefined
      ? t("pages", { count: material.pages })
      : material.wordCount !== undefined
        ? t("words", { count: material.wordCount })
        : null,
    uploadedLabel,
  ].filter((part): part is string => Boolean(part));

  return (
    <div className="border-border flex items-center gap-3 border-b border-dashed py-3 last:border-b-0">
      <span className="bg-surface-2 text-ink-2 flex size-10 shrink-0 items-center justify-center rounded-[var(--r-btn)]">
        <Icon size={20} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-ink truncate text-[14px] font-extrabold">{material.name}</div>
        <div className="text-muted mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] font-semibold">
          {metaParts.map((part, i) => (
            <Fragment key={i}>
              {i > 0 && (
                <span aria-hidden="true" className="opacity-60">
                  ·
                </span>
              )}
              <span className="truncate">{part}</span>
            </Fragment>
          ))}
        </div>
        {material.status === "error" && material.errorMessage && (
          <div className="text-red mt-1 flex items-center gap-1 text-[12px] font-bold">
            <WarningCircle size={13} aria-hidden />
            {material.errorMessage}
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {lessonHref && (
          <Link
            href={lessonHref}
            className="text-primary hover:bg-primary-soft inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[12.5px] font-extrabold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft"
          >
            {t("openLesson")}
            <ArrowRight size={12} aria-hidden />
          </Link>
        )}
        <span
          className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold whitespace-nowrap ${STATUS_CLASS[material.status]}`}
        >
          {t(STATUS_LABEL_KEY[material.status])}
        </span>
      </div>
    </div>
  );
}
