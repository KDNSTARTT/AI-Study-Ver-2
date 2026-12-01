import { ArrowLeft } from "@phosphor-icons/react/dist/ssr";
import { getTranslations } from "next-intl/server";
import Link from "next/link";

import LibraryDocumentList from "@/components/library/library-document-list";
import LibraryFilters from "@/components/library/library-filters";
import UniversityDirectory from "@/components/library/university-directory";
import UploadLibraryDialog from "@/components/library/upload-library-dialog";
import PageHeader from "@/components/ui/page-header";
import { libraryHref, loadLibraryDocumentPage, type LibraryBrowseParams } from "@/lib/library-browse";
import { getSessionProvider } from "@/lib/session-profile";

export default async function LibraryPage({
  searchParams,
}: {
  searchParams: Promise<LibraryBrowseParams>;
}) {
  const params = await searchParams;
  const provider = getSessionProvider();
  const [catalog, t] = await Promise.all([
    provider.getLibraryCatalog(),
    getTranslations("library"),
  ]);
  const school = catalog.schools.find((entry) => entry.id === params.school);
  const subjectId = catalog.subjects.find((entry) => entry.id === params.subject)?.id;
  const upload = (
    <UploadLibraryDialog
      schools={catalog.schools}
      subjects={catalog.subjects}
      triggerLabel={t("uploadCta")}
      triggerClassName="btn btn-primary"
    />
  );
  if (!school) {
    return (
      <div>
        <PageHeader title={t("title")} subtitle={t("subtitle")} action={upload} />
        <UniversityDirectory schools={catalog.schools} />
      </div>
    );
  }

  const firstPage = await loadLibraryDocumentPage(provider, school.id, subjectId);
  return (
    <div>
      <Link
        href={libraryHref()}
        className="text-muted hover:text-primary focus-visible:ring-primary-soft mb-3 inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-[var(--r-btn)] px-1 py-0.5 text-[13px] font-extrabold transition duration-150 active:translate-y-px focus-visible:outline-none focus-visible:ring-[3.5px]"
      >
        <ArrowLeft size={14} aria-hidden />
        {t("backToUniversities")}
      </Link>
      <PageHeader
        title={school.name}
        count={subjectId ? undefined : t("count", { count: school.documentCount })}
        action={upload}
      />
      <div className="mb-4">
        <LibraryFilters schoolId={school.id} subjectId={subjectId} subjects={catalog.subjects} />
      </div>
      <LibraryDocumentList
        key={JSON.stringify([school.id, subjectId, ...firstPage.documents.map((doc) => doc.id)])}
        schoolId={school.id}
        subjectId={subjectId}
        firstPage={firstPage}
      />
    </div>
  );
}
