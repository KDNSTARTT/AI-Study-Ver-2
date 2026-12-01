"use client";

import { Files } from "@phosphor-icons/react/dist/ssr";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import MaterialRow from "@/components/materials/material-row";
import PasteTextDialog from "@/components/materials/paste-text-dialog";
import UploadMaterialDialog from "@/components/materials/upload-material-dialog";
import PageHeader from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/state-blocks";
import type { Course, Material, MaterialAnalysis } from "@/lib/types";

const PILL_BASE =
  "cursor-pointer rounded-full px-3.5 py-1.5 text-[12.5px] font-extrabold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft";
const PILL_ACTIVE = "bg-primary-soft text-primary";
const PILL_IDLE = "border-border text-ink-2 border bg-surface hover:bg-surface-2";

export default function MaterialsBoard({
  materials,
  courses,
  analyses,
  lessonIds,
}: {
  materials: Material[];
  courses: Course[];
  analyses: Record<string, MaterialAnalysis>;
  lessonIds: Record<string, string>;
}) {
  const t = useTranslations("materials");
  const [filter, setFilter] = useState<string | null>(null);

  const filtered = useMemo(
    () => (filter ? materials.filter((m) => m.courseId === filter) : materials),
    [materials, filter],
  );
  const courseName = (id: string) => courses.find((c) => c.id === id)?.name;

  return (
    <div>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        count={t("countTotal", { count: materials.length })}
        action={
          <>
            <UploadMaterialDialog
              courses={courses}
              triggerLabel={t("uploadCta")}
              triggerClassName="btn btn-primary"
            />
            <PasteTextDialog
              courses={courses}
              triggerLabel={t("pasteCta")}
              triggerClassName="btn btn-secondary"
            />
          </>
        }
      />

      <div className="mb-4 flex flex-wrap gap-2">
        <button
          type="button"
          aria-pressed={filter === null}
          onClick={() => setFilter(null)}
          className={`${PILL_BASE} ${filter === null ? PILL_ACTIVE : PILL_IDLE}`}
        >
          {t("filterAll")}
        </button>
        {courses.map((course) => (
          <button
            key={course.id}
            type="button"
            aria-pressed={filter === course.id}
            onClick={() => setFilter(course.id)}
            className={`${PILL_BASE} ${filter === course.id ? PILL_ACTIVE : PILL_IDLE}`}
          >
            {course.name}
          </button>
        ))}
      </div>

      <section className="card">
        {filtered.length === 0 ? (
          <EmptyState
            title={filter ? t("emptyFilter") : t("emptyAll")}
            icon={<Files size={26} aria-hidden />}
          />
        ) : (
          <div className="flex flex-col">
            {filtered.map((material) => (
              <MaterialRow
                key={material.id}
                material={material}
                courseName={courseName(material.courseId)}
                analysis={analyses[material.id]}
                lessonId={lessonIds[material.id]}
                lessonEntry="materials"
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
