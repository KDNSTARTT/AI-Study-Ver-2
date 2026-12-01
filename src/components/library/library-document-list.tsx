"use client";

import { SpinnerGap } from "@phosphor-icons/react/dist/ssr";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { EmptyState } from "@/components/ui/state-blocks";
import { loadMoreLibraryDocumentsAction } from "@/lib/actions/library";
import type { LibraryDocumentPage } from "@/lib/library-browse";
import DocCard from "./doc-card";

export default function LibraryDocumentList({
  schoolId,
  subjectId,
  firstPage,
}: {
  schoolId: string;
  subjectId?: string;
  firstPage: LibraryDocumentPage;
}) {
  const t = useTranslations("library");
  const [more, setMore] = useState<LibraryDocumentPage | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, startLoading] = useTransition();
  const documents = [...firstPage.documents, ...(more?.documents ?? [])];
  const cursor = more ? more.nextCursor : firstPage.nextCursor;

  function showMore() {
    if (!cursor || loading) return;
    setFailed(false);
    startLoading(async () => {
      const next = await loadMoreLibraryDocumentsAction(schoolId, subjectId, cursor).catch(() => null);
      if (!next) {
        setFailed(true);
        return;
      }
      setMore((current) => {
        const previous = current?.documents ?? [];
        const seen = new Set([...firstPage.documents, ...previous].map((doc) => doc.id));
        return {
          documents: [...previous, ...next.documents.filter((doc) => !seen.has(doc.id))],
          nextCursor: next.nextCursor,
        };
      });
    });
  }

  if (documents.length === 0) {
    return (
      <section className="card">
        <EmptyState title={t("emptyTitle")} hint={subjectId ? t("emptyHint") : undefined} />
      </section>
    );
  }

  return (
    <>
      <div className="grid grid-cols-1 gap-[18px] md:grid-cols-2 xl:grid-cols-3">
        {documents.map((doc) => <DocCard key={doc.id} doc={doc} subjectId={subjectId} />)}
      </div>
      {cursor && (
        <div className="mt-5 flex flex-col items-center gap-2">
          <button type="button" className="btn btn-secondary" disabled={loading} onClick={showMore}>
            {loading && <SpinnerGap size={16} className="motion-safe:animate-spin" aria-hidden />}
            {t(loading ? "loadingMore" : "showMore")}
          </button>
          {failed && <p className="text-red text-[13px] font-bold" role="alert">{t("loadMoreFailed")}</p>}
        </div>
      )}
    </>
  );
}
