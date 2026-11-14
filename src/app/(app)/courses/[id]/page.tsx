import { ArrowLeft, ArrowRight, BookOpenText, CalendarBlank, Exam } from "@phosphor-icons/react/dist/ssr";
import { getLocale, getTranslations } from "next-intl/server";
import Link from "next/link";
import { notFound } from "next/navigation";

import MaterialRow from "@/components/materials/material-row";
import PasteTextDialog from "@/components/materials/paste-text-dialog";
import UploadMaterialDialog from "@/components/materials/upload-material-dialog";
import SectionCard from "@/components/ui/section-card";
import { EmptyState } from "@/components/ui/state-blocks";
import { COURSE_SOFT_CLASS } from "@/lib/course-color";
import { getSessionProvider } from "@/lib/session-profile";
import { daysUntil } from "@/lib/dates";
import type { CourseDetail, MaterialAnalysis } from "@/lib/types";

async function loadCourse(id: string): Promise<CourseDetail | null> {
  try {
    return await getSessionProvider().getCourse(id);
  } catch {
    return null;
  }
}

async function loadAnalyses(id: string): Promise<Record<string, MaterialAnalysis>> {
  try {
    const analyses = await getSessionProvider().getMaterialAnalyses(id);
    return Object.fromEntries(analyses.map((analysis) => [analysis.materialId, analysis]));
  } catch {
    return {};
  }
}

export default async function CourseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [detail, analysesByMaterial] = await Promise.all([loadCourse(id), loadAnalyses(id)]);
  if (!detail) notFound();

  const { course, materials, lessons, accuracyPct, dueCards } = detail;
  const [t, tMaterials, tCommon, locale] = await Promise.all([
    getTranslations("courses"),
    getTranslations("materials"),
    getTranslations("common"),
    getLocale(),
  ]);

  const daysLeft = daysUntil(course.examDate);
  const examDate = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }).format(
    new Date(course.examDate),
  );
  const lessonForMaterial = (materialId: string) =>
    lessons.find((lesson) => lesson.materialId === materialId);

  const ghostTrigger =
    "text-primary hover:bg-primary-soft inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[13px] font-extrabold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft";

  const stats = [
    {
      label: t("statsAccuracy"),
      value: accuracyPct === null ? t("noAccuracy") : `${accuracyPct}%`,
      warn: accuracyPct !== null && accuracyPct < 50,
    },
    { label: t("statsDueCards"), value: t("dueCardsValue", { count: dueCards }), warn: false },
    { label: t("statsLessons"), value: `${lessons.length}`, warn: false },
    { label: t("statsMaterials"), value: `${materials.length}`, warn: false },
  ];

  return (
    <div className="flex flex-col gap-[18px]">
      <Link
        href="/courses"
        className="text-muted hover:text-primary inline-flex w-fit cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 text-[13px] font-extrabold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft"
      >
        <ArrowLeft size={14} aria-hidden />
        {t("backToCourses")}
      </Link>

      <section className="card flex flex-col gap-4">
        <div className="flex flex-wrap items-start gap-4">
          <span
            className={`flex size-12 shrink-0 items-center justify-center rounded-[var(--r-btn)] ${COURSE_SOFT_CLASS[course.color]}`}
          >
            <BookOpenText size={24} weight="fill" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-ink text-[22px] leading-tight font-bold">
                {course.name}
              </h1>
              {course.code && (
                <span className="bg-surface-2 text-muted rounded-full px-2.5 py-1 text-[11.5px] font-extrabold">
                  {course.code}
                </span>
              )}
            </div>
            <p className="text-muted mt-0.5 text-[13px] font-semibold">{course.description}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="bg-surface-2 text-ink-2 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-extrabold">
              <CalendarBlank size={14} aria-hidden />
              {examDate}
            </span>
            <span
              className={`font-display rounded-full px-3 py-1.5 text-[12.5px] font-bold ${
                daysLeft <= 7 ? "bg-red-soft text-red" : "bg-surface-2 text-muted"
              }`}
            >
              {t("daysLeft", { count: daysLeft })}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {stats.map((stat) => (
            <div
              key={stat.label}
              className="bg-surface-2 rounded-[var(--r-btn)] px-3.5 py-2.5 shadow-[inset_0_-2px_0_rgba(42,33,25,0.05),inset_0_1px_0_rgba(255,255,255,0.8)]"
            >
              <div className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
                {stat.label}
              </div>
              <div
                className={`font-display mt-0.5 text-[16px] font-bold ${stat.warn ? "text-red" : "text-ink"}`}
              >
                {stat.value}
              </div>
            </div>
          ))}
        </div>

        <div className="bg-surface-2 text-ink-2 flex items-start gap-2 rounded-[var(--r-btn)] px-3.5 py-2.5 text-[13px] font-bold shadow-[inset_0_-2px_0_rgba(42,33,25,0.05),inset_0_1px_0_rgba(255,255,255,0.8)]">
          <span className="text-primary mt-0.5 shrink-0">
            <Exam size={16} weight="fill" aria-hidden />
          </span>
          <span>
            <span className="text-muted mr-1.5 text-[10.5px] font-extrabold tracking-[0.5px] uppercase">
              {t("goalLabel")}
            </span>
            {course.goal}
          </span>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-[18px] lg:grid-cols-12">
        <SectionCard title={t("lessonsTitle")} className="lg:col-span-7">
          {lessons.length === 0 ? (
            <EmptyState title={t("emptyLessons")} />
          ) : (
            <div className="flex flex-col">
              {lessons.map((lesson) => (
                <Link
                  key={lesson.id}
                  href={`/lessons/${lesson.id}?from=course`}
                  className="group focus-visible:ring-primary-soft -mx-2 flex items-start gap-3 rounded-[var(--r-btn)] px-2 py-2.5 transition-colors duration-150 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-[3.5px]"
                >
                  <span className="bg-primary-soft text-primary mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-[var(--r-btn)]">
                    <BookOpenText size={18} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="text-ink block truncate text-[14px] font-extrabold">
                      {lesson.title}
                    </span>
                    <span className="text-muted mt-0.5 block truncate text-[12.5px] font-semibold">
                      {lesson.summary}
                    </span>
                    <span className="text-muted mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11.5px] font-bold">
                      <span>{tCommon("minutes", { count: lesson.estimatedMinutes })}</span>
                      <span>{t("lessonCards", { count: lesson.flashcardCount })}</span>
                      {lesson.quizId && (
                        <span className="text-primary inline-flex items-center gap-1">
                          <Exam size={12} aria-hidden />
                          {t("hasQuiz")}
                        </span>
                      )}
                    </span>
                  </span>
                  <ArrowRight
                    size={16}
                    aria-hidden
                    className="text-primary mt-2 shrink-0 opacity-0 transition-opacity duration-150 group-hover:opacity-100"
                  />
                </Link>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard
          title={t("materialsTitle")}
          className="lg:col-span-5"
          action={
            <div className="flex items-center gap-2">
              <UploadMaterialDialog
                courses={[{ id: course.id, name: course.name }]}
                courseId={course.id}
                triggerLabel={tMaterials("uploadCta")}
                triggerClassName={ghostTrigger}
              />
              <PasteTextDialog
                courses={[{ id: course.id, name: course.name }]}
                courseId={course.id}
                triggerLabel={tMaterials("pasteCta")}
                triggerClassName={ghostTrigger}
              />
            </div>
          }
        >
          {materials.length === 0 ? (
            <EmptyState title={t("emptyMaterials")} />
          ) : (
            <div className="flex flex-col">
              {materials.map((material) => {
                const lesson = lessonForMaterial(material.id);
                return (
                  <MaterialRow
                    key={material.id}
                    material={material}
                    lessonHref={lesson && material.status === "analyzed" ? `/lessons/${lesson.id}?from=course` : undefined}
                    analysis={analysesByMaterial[material.id]}
                    canGenerateLesson={material.status === "analyzed" && !lesson}
                  />
                );
              })}
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
