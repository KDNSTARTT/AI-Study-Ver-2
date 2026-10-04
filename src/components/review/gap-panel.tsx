"use client";

import { CheckCircle } from "@phosphor-icons/react/dist/ssr";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTransition } from "react";

import {
  generateCardsFromGapAction,
  generateQuizFromGapAction,
  setGapStatusAction,
  type GenerateFromGapError,
} from "@/lib/actions/gaps";
import { daysUntil } from "@/lib/dates";
import type { KnowledgeGap } from "@/lib/types";
import { EmptyState } from "@/components/ui/state-blocks";
import SectionCard from "@/components/ui/section-card";

const SEVERITY_CLASS: Record<KnowledgeGap["severity"], string> = {
  high: "bg-red-soft text-red",
  medium: "bg-amber-soft text-amber",
  low: "bg-surface-2 text-muted",
};

const SEVERITY_KEY: Record<KnowledgeGap["severity"], string> = {
  high: "gapSeverityHigh",
  medium: "gapSeverityMedium",
  low: "gapSeverityLow",
};

const ERROR_KEY: Record<GenerateFromGapError, string> = {
  noSource: "gapNoSource",
  cardsExist: "gapCardsExist",
  quizExists: "gapQuizExists",
  aiFailed: "gapAiFailed",
  unknown: "gapActionFailed",
};

const ACTION_PRIMARY =
  "inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--r-btn)] px-2.5 py-1.5 text-[12px] font-extrabold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft bg-primary-soft text-primary hover:bg-primary-soft/80 disabled:cursor-default disabled:opacity-60";
const ACTION_SECONDARY =
  "inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--r-btn)] px-2.5 py-1.5 text-[12px] font-extrabold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft border-border bg-surface text-ink-2 hover:bg-surface-2 border disabled:cursor-default disabled:opacity-60";

export default function GapPanel({
  gaps,
  courseNames,
}: {
  gaps: KnowledgeGap[];
  courseNames: Record<string, string>;
}) {
  const t = useTranslations("review");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<{ gapId: string; kind: "cards" | "quiz" } | null>(null);
  const [error, setError] = useState<{ gapId: string; key: string } | null>(null);

  function master(gapId: string) {
    if (pending) return;
    startTransition(async () => {
      await setGapStatusAction(gapId, "mastered");
      router.refresh();
    });
  }

  function generate(gapId: string, kind: "cards" | "quiz") {
    if (pending) return;
    setBusy({ gapId, kind });
    setError(null);
    startTransition(async () => {
      const result =
        kind === "cards"
          ? await generateCardsFromGapAction(gapId)
          : await generateQuizFromGapAction(gapId);
      setBusy(null);
      if (!result.ok) {
        setError({ gapId, key: ERROR_KEY[result.error] });
        return;
      }
      router.refresh();
    });
  }

  return (
    <SectionCard title={t("gapsTitle")}>
      {gaps.length === 0 ? (
        <EmptyState
          title={t("gapsEmpty")}
          hint={t("gapsEmptyHint")}
          icon={<CheckCircle size={26} aria-hidden />}
        />
      ) : (
        <div className="flex flex-col">
          {gaps.map((gap) => {
            const courseName = courseNames[gap.courseId];
            return (
              <div
                key={gap.id}
                className={`border-border border-b border-dashed py-3.5 last:border-b-0 ${
                  pending ? "opacity-60" : ""
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-ink truncate text-[14px] font-extrabold">{gap.topic}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11.5px] font-bold">
                      {courseName && (
                        <span className="bg-surface-2 text-muted rounded-full px-2.5 py-0.5">
                          {courseName}
                        </span>
                      )}
                      <span className="text-muted">
                        {t("gapLastSeen", { count: -daysUntil(gap.lastSeenAt) })}
                      </span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span
                      className={`font-display rounded-full px-2.5 py-1 text-[12px] font-bold ${
                        gap.accuracyPct < 50 ? "text-red" : "text-ink-2"
                      } bg-surface-2`}
                    >
                      {gap.accuracyPct}%
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold ${SEVERITY_CLASS[gap.severity]}`}
                    >
                      {t(SEVERITY_KEY[gap.severity])}
                    </span>
                  </div>
                </div>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <Link
                    href={`/review/flashcards?course=${gap.courseId}&topic=${encodeURIComponent(gap.topic)}`}
                    className={ACTION_PRIMARY}
                  >
                    {t("gapPractice")}
                  </Link>
                  <button
                    type="button"
                    className={ACTION_SECONDARY}
                    disabled={pending}
                    onClick={() => generate(gap.id, "cards")}
                  >
                    {busy?.gapId === gap.id && busy.kind === "cards"
                      ? t("gapGenerating")
                      : t("gapGenerateCards")}
                  </button>
                  <button
                    type="button"
                    className={ACTION_SECONDARY}
                    disabled={pending}
                    onClick={() => generate(gap.id, "quiz")}
                  >
                    {busy?.gapId === gap.id && busy.kind === "quiz"
                      ? t("gapGenerating")
                      : t("gapGenerateQuiz")}
                  </button>
                  <button
                    type="button"
                    className={ACTION_SECONDARY}
                    disabled={pending}
                    onClick={() => master(gap.id)}
                  >
                    {t("gapMaster")}
                  </button>
                </div>
                {error?.gapId === gap.id && (
                  <p className="text-red mt-2 text-[12px] font-bold">{t(error.key)}</p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </SectionCard>
  );
}
