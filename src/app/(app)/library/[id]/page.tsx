import { ArrowLeft, DownloadSimple, Eye } from "@phosphor-icons/react/dist/ssr";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { notFound } from "next/navigation";

import DownloadButton from "@/components/library/download-button";
import ReportButton from "@/components/library/report-button";
import { EmptyState } from "@/components/ui/state-blocks";
import { getSessionProvider } from "@/lib/session-profile";
import { libraryHref, type LibraryBrowseParams } from "@/lib/library-browse";
import type { LibraryDocumentDetail } from "@/lib/types";

async function loadDocument(id: string): Promise<LibraryDocumentDetail | null> {
  try {
    return await getSessionProvider().getLibraryDocument(id);
  } catch {
    return null;
  }
}

const TYPE_LABEL_KEY = {
  pdf: "docTypePdf",
  docx: "docTypeDocx",
  txt: "docTypeTxt",
} as const;

export default async function LibraryDocumentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<LibraryBrowseParams>;
}) {
  const { id } = await params;
  const [doc, t, filters] = await Promise.all([loadDocument(id), getTranslations("library"), searchParams]);
  if (!doc) notFound();
  const schoolId = filters.school === doc.schoolId ? doc.schoolId : undefined;
  const subjectId = filters.subject === doc.subjectId ? doc.subjectId : undefined;

  return (
    <div className="flex flex-col gap-[18px]">
      <Link
        href={libraryHref(schoolId, subjectId)}
        className="text-muted hover:text-primary inline-flex w-fit cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 text-[13px] font-extrabold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft"
      >
        <ArrowLeft size={14} aria-hidden />
        {t("backToLibrary")}
      </Link>

      <section className="card flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-ink text-[22px] leading-tight font-bold">
                {doc.title}
              </h1>
              <span className="bg-surface-2 text-muted rounded-full px-2.5 py-1 text-[11.5px] font-extrabold">
                {t(TYPE_LABEL_KEY[doc.type])}
              </span>
            </div>
            <p className="text-muted mt-1 text-[13px] font-semibold">
              {doc.schoolName} · {doc.subjectName}
              {doc.courseCode ? ` · ${doc.courseCode}` : ""}
            </p>
          </div>
          <div className="flex flex-col items-start gap-3 sm:items-end">
            <div className="text-muted flex items-center gap-3 text-[12px] font-bold">
              <span>{t("statsWords")}: {doc.wordCount}</span>
              <span className="inline-flex items-center gap-1">
                <DownloadSimple size={13} aria-hidden />
                {t("statsDownloads")}: {doc.downloadsCount}
              </span>
            </div>
            <div className="flex items-start gap-3">
              <DownloadButton documentId={doc.id} />
              <ReportButton documentId={doc.id} />
            </div>
          </div>
        </div>
      </section>

      <section className="card flex flex-col gap-3">
        {doc.type === "pdf" &&
          (doc.previewUrl ? (
            <>
              <h2 className="card-title inline-flex items-center gap-2">
                <Eye size={17} aria-hidden />
                {t("previewPdfTitle")}
              </h2>
              {/* The presigned URL renders the real file inline; a pdf.js
                  custom viewer is the designated upgrade if the iframe UX
                  disappoints (architecture.md, 9c). */}
              <iframe
                src={doc.previewUrl}
                title={doc.title}
                className="bg-surface-2 h-[640px] w-full rounded-[var(--r-btn)] border"
              />
            </>
          ) : (
            <EmptyState title={t("previewUnavailable")} />
          ))}
        {doc.type === "docx" && (
          <>
            <h2 className="card-title">{t("previewDocxTitle")}</h2>
            {/* mammoth HTML converted at upload, stored once in preview_html */}
            <div
              className="docx-preview max-w-none"
              dangerouslySetInnerHTML={{ __html: doc.previewHtml ?? "" }}
            />
          </>
        )}
        {doc.type === "txt" && (
          <>
            <h2 className="card-title">{t("previewTxtTitle")}</h2>
            <p className="text-ink-2 max-h-[640px] overflow-y-auto whitespace-pre-wrap text-[14px] leading-relaxed font-semibold">
              {doc.text}
            </p>
          </>
        )}
      </section>
    </div>
  );
}
