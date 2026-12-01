import Link from "next/link";
import { useTranslations } from "next-intl";
import { DownloadSimple, FileDoc, FilePdf, FileText } from "@phosphor-icons/react/dist/ssr";

import type { LibraryDocumentCard } from "@/lib/types";
import { libraryHref } from "@/lib/library-browse";

const TYPE_ICON = {
  pdf: FilePdf,
  docx: FileDoc,
  txt: FileText,
} as const;

const TYPE_LABEL_KEY = {
  pdf: "docTypePdf",
  docx: "docTypeDocx",
  txt: "docTypeTxt",
} as const;

export default function DocCard({ doc, subjectId }: { doc: LibraryDocumentCard; subjectId?: string }) {
  const t = useTranslations("library");
  const Icon = TYPE_ICON[doc.type];

  return (
    <Link
      href={libraryHref(doc.schoolId, subjectId, doc.id)}
      className="card group focus-visible:ring-primary-soft flex cursor-pointer flex-col gap-3 transition-transform duration-200 hover:-translate-y-[2px] active:translate-y-0 focus-visible:outline-none focus-visible:ring-[3.5px]"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="bg-primary-soft text-primary flex size-10 items-center justify-center rounded-[var(--r-btn)]">
          <Icon size={20} weight="fill" aria-hidden />
        </span>
        <span className="bg-surface-2 text-muted rounded-full px-2.5 py-1 text-[11.5px] font-extrabold">
          {t(TYPE_LABEL_KEY[doc.type])}
        </span>
      </div>

      <div className="min-w-0">
        <h2 className="font-display text-ink line-clamp-2 text-[16.5px] leading-snug font-bold">
          {doc.title}
        </h2>
        <p className="text-muted mt-1 truncate text-[13px] font-semibold">
          {doc.schoolName} · {doc.subjectName}
          {doc.courseCode ? ` · ${doc.courseCode}` : ""}
        </p>
      </div>

      <div className="text-muted flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] font-bold">
        <span>{t("cardWords", { count: doc.wordCount })}</span>
        <span className="inline-flex items-center gap-1">
          <DownloadSimple size={13} aria-hidden />
          {t("cardDownloads", { count: doc.downloadsCount })}
        </span>
      </div>
    </Link>
  );
}
