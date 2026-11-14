"use client";

import { useTranslations } from "next-intl";
import { useRouter, useSearchParams } from "next/navigation";

import FilterableSelect from "@/components/library/filterable-select";
import type { School, Subject } from "@/lib/types";

/**
 * The school -> subject browse filter. Both selects push URL search params
 * (the page re-renders server-side with the filtered query); picking a school
 * resets the subject so the pair always stays coherent. Schools show the full
 * name (Task 9, user-requested: never the short name), and both catalogs are
 * type-to-narrow — 155 schools / 138 subjects are too many to scroll.
 */
export default function LibraryFilters({
  schools,
  subjects,
}: {
  schools: School[];
  subjects: Subject[];
}) {
  const t = useTranslations("library");
  const router = useRouter();
  const params = useSearchParams();
  const schoolId = params.get("school") ?? "";
  const subjectId = params.get("subject") ?? "";

  function push(next: { school?: string; subject?: string }) {
    const query = new URLSearchParams();
    const nextSchool = next.school !== undefined ? next.school : schoolId;
    const nextSubject = next.subject !== undefined ? next.subject : subjectId;
    if (nextSchool) query.set("school", nextSchool);
    if (nextSubject) query.set("subject", nextSubject);
    const suffix = query.toString();
    router.push(suffix ? `/library?${suffix}` : "/library");
  }

  return (
    <div className="flex flex-wrap gap-2.5">
      <FilterableSelect
        className="w-full sm:w-[300px]"
        selectLabel={t("filterSchool")}
        searchLabel={t("searchSchool")}
        noMatchLabel={t("searchNoMatch")}
        allLabel={t("filterAll")}
        value={schoolId}
        onChange={(next) => push({ school: next, subject: "" })}
        options={schools.map((school) => ({ value: school.id, label: school.name }))}
      />
      <FilterableSelect
        className="w-full sm:w-[300px]"
        selectLabel={t("filterSubject")}
        searchLabel={t("searchSubject")}
        noMatchLabel={t("searchNoMatch")}
        allLabel={t("filterAll")}
        value={subjectId}
        onChange={(next) => push({ subject: next })}
        options={subjects.map((subject) => ({ value: subject.id, label: subject.name }))}
      />
    </div>
  );
}
