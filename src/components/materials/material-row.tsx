"use client";

import DeleteContentButton from "./delete-content-button";

import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  ArrowRight,
  BookOpenText,
  CaretDown,
  CaretUp,
  ClipboardText,
  FileDoc,
  FilePdf,
  FileText,
  Sparkle,
  SpinnerGap,
  WarningCircle,
} from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import type { ComponentType } from "react";
import { Fragment, useState, useTransition } from "react";

import { analyzeMaterialAction, generateLessonAction } from "@/lib/actions/ai";
import { daysUntil } from "@/lib/dates";
import type { Material, MaterialAnalysis } from "@/lib/types";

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

const ANALYZE_BUTTON =
  "inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--r-btn)] px-2.5 py-1.5 text-[12px] font-extrabold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft disabled:cursor-default disabled:opacity-60";
const ANALYZE_FIRST = "bg-primary-soft text-primary hover:bg-primary-soft/80";
const ANALYZE_AGAIN = "border-border bg-surface text-ink-2 hover:bg-surface-2 border";

const CHIP =
  "bg-surface text-ink-2 border-border inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11.5px] font-bold";
const SECTION_LABEL =
  "text-muted text-[10.5px] font-extrabold tracking-[0.5px] uppercase";

export default function MaterialRow({
  material,
  courseName,
  lessonHref,
  analysis,
  canGenerateLesson,
}: {
  material: Material;
  courseName?: string;
  lessonHref?: string;
  analysis?: MaterialAnalysis | null;
  /** analyzed material without a lesson yet: shows the Generate lesson entry */
  canGenerateLesson?: boolean;
}) {
  const t = useTranslations("materials");
  const router = useRouter();
  const Icon = TYPE_ICON[material.type];

  const [pending, startTransition] = useTransition();
  const [creating, startCreating] = useTransition();
  const [actionError, setActionError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  function runAnalyze() {
    if (pending) return;
    setActionError(null);
    startTransition(async () => {
      const result = await analyzeMaterialAction(material.id);
      if (!result.ok) {
        setActionError(
          t(result.error === "noText" ? "analyzeNoText" : result.error === "aiFailed" ? "aiFailed" : "failed"),
        );
        return;
      }
      setExpanded(true);
    });
  }

  function runGenerateLesson() {
    if (creating) return;
    setActionError(null);
    startCreating(async () => {
      const result = await generateLessonAction(material.id);
      if (!result.ok) {
        setActionError(
          t(result.error === "noAnalysis" ? "noAnalysis" : result.error === "aiFailed" ? "aiFailed" : "failed"),
        );
        return;
      }
      // generating happens from the course detail card, so back returns there
      router.push(`/lessons/${result.lessonId}?from=course`);
    });
  }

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

  const showAnalyze = material.status !== "processing";

  return (
    <div className="border-border flex flex-col border-b border-dashed py-3 last:border-b-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="bg-surface-2 text-ink-2 flex size-10 shrink-0 items-center justify-center rounded-[var(--r-btn)]">
          <Icon size={20} aria-hidden />
        </span>
        <div className="min-w-[160px] flex-1">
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
        {/* min-w-max: never squeeze below the buttons' own width — in a narrow
            course-detail column the whole group wraps under the title instead. */}
        <div className="ml-auto flex min-w-max flex-col items-end gap-1.5">
          <div className="flex items-center gap-2">
            {canGenerateLesson && material.status === "analyzed" && (
              <button
                type="button"
                className={`${ANALYZE_BUTTON} ${ANALYZE_FIRST}`}
                disabled={creating || pending}
                onClick={runGenerateLesson}
              >
                {creating ? (
                  <SpinnerGap size={14} className="animate-spin" aria-hidden />
                ) : (
                  <BookOpenText size={14} weight="fill" aria-hidden />
                )}
                {creating ? t("creating") : t("createLesson")}
              </button>
            )}
            {showAnalyze && (
              <button
                type="button"
                className={`${ANALYZE_BUTTON} ${material.status === "pending" ? ANALYZE_FIRST : ANALYZE_AGAIN}`}
                disabled={pending}
                onClick={runAnalyze}
              >
                {pending ? (
                  <SpinnerGap size={14} className="animate-spin" aria-hidden />
                ) : (
                  <Sparkle size={14} weight="fill" aria-hidden />
                )}
                {pending ? t("analyzing") : material.status === "pending" ? t("analyze") : t("reanalyze")}
              </button>
            )}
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
            <DeleteContentButton kind="material" id={material.id} name={material.name} />
          </div>
          {analysis && material.status === "analyzed" && (
            <button
              type="button"
              className="text-muted hover:text-primary hover:bg-primary-soft inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[12px] font-extrabold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft"
              aria-expanded={expanded}
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded ? <CaretUp size={12} aria-hidden /> : <CaretDown size={12} aria-hidden />}
              {expanded ? t("hideAnalysis") : t("viewAnalysis")}
            </button>
          )}
          {actionError && (
            <div className="text-red flex items-center gap-1 text-right text-[12px] font-bold">
              <WarningCircle size={13} aria-hidden />
              {actionError}
            </div>
          )}
        </div>
      </div>

      {expanded && analysis && (
        <div className="bg-surface-2 mt-3 flex flex-col gap-3 rounded-[var(--r-btn)] p-3.5 shadow-[inset_0_-2px_0_rgba(42,33,25,0.05),inset_0_1px_0_rgba(255,255,255,0.8)]">
          <div>
            <div className={SECTION_LABEL}>{t("analysisSummary")}</div>
            <p className="text-ink-2 mt-1 text-[13px] font-semibold leading-relaxed">{analysis.summary}</p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <div className={SECTION_LABEL}>{t("analysisTopics")}</div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {analysis.topics.map((topic, i) => (
                  <span key={`${topic}-${i}`} className={CHIP}>
                    {topic}
                  </span>
                ))}
              </div>
            </div>
            <div>
              <div className={SECTION_LABEL}>{t("analysisKeywords")}</div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {analysis.keywords.map((keyword, i) => (
                  <span key={`${keyword}-${i}`} className={CHIP}>
                    {keyword}
                  </span>
                ))}
              </div>
            </div>
          </div>
          <div>
            <div className={SECTION_LABEL}>{t("analysisKeyConcepts")}</div>
            <ul className="text-ink-2 mt-1.5 flex list-disc flex-col gap-1 pl-5 text-[13px] font-semibold">
              {analysis.keyConcepts.map((concept, i) => (
                <li key={`${concept}-${i}`}>{concept}</li>
              ))}
            </ul>
          </div>
          <div>
            <div className={SECTION_LABEL}>{t("analysisReviewQuestions")}</div>
            <ol className="text-ink-2 mt-1.5 flex list-decimal flex-col gap-1 pl-5 text-[13px] font-semibold">
              {analysis.reviewQuestions.map((question, i) => (
                <li key={`${question}-${i}`}>{question}</li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </div>
  );
}
