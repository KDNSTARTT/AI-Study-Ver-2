import { Suspense } from "react";
import { getTranslations } from "next-intl/server";

import DocCard from "@/components/library/doc-card";
import LibraryFilters from "@/components/library/library-filters";
import UploadLibraryDialog from "@/components/library/upload-library-dialog";
import PageHeader from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/state-blocks";
import { getSessionProvider } from "@/lib/session-profile";

export default async function LibraryPage({
  searchParams,
}: {
  searchParams: Promise<{ school?: string; subject?: string }>;
}) {
  const params = await searchParams;
  const provider = getSessionProvider();
  const [catalog, documents, t] = await Promise.all([
    provider.getLibraryCatalog(),
    provider.getLibraryDocuments({
      schoolId: params.school || undefined,
      subjectId: params.subject || undefined,
    }),
    getTranslations("library"),
  ]);

  return (
    <div>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        count={t("count", { count: documents.length })}
        action={
          <UploadLibraryDialog
            schools={catalog.schools}
            subjects={catalog.subjects}
            triggerLabel={t("uploadCta")}
            triggerClassName="btn btn-primary"
          />
        }
      />
      <div className="mb-4">
        <Suspense fallback={null}>
          <LibraryFilters schools={catalog.schools} subjects={catalog.subjects} />
        </Suspense>
      </div>
      {documents.length === 0 ? (
        <section className="card">
          <EmptyState title={t("emptyTitle")} hint={t("emptyHint")} />
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-[18px] md:grid-cols-2 xl:grid-cols-3">
          {documents.map((doc) => (
            <DocCard key={doc.id} doc={doc} />
          ))}
        </div>
      )}
    </div>
  );
}
