"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";

import FilterableSelect from "@/components/library/filterable-select";
import { libraryHref } from "@/lib/library-browse";
import type { Subject } from "@/lib/types";

export default function LibraryFilters({
  schoolId,
  subjectId,
  subjects,
}: {
  schoolId: string;
  subjectId?: string;
  subjects: Subject[];
}) {
  const t = useTranslations("library");
  const router = useRouter();
  return (
    <FilterableSelect
      className="w-full sm:w-[300px]"
      selectLabel={t("filterSubject")}
      searchLabel={t("searchSubject")}
      noMatchLabel={t("searchNoMatch")}
      allLabel={t("filterAll")}
      value={subjectId ?? ""}
      onChange={(next) => router.push(libraryHref(schoolId, next))}
      options={subjects.map((subject) => ({ value: subject.id, label: subject.name }))}
    />
  );
}
