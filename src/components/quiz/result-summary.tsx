"use client";

import { ArrowsClockwise, CheckCircle, HouseSimple, Target, Trophy, XCircle } from "@phosphor-icons/react/dist/ssr";
import { useTranslations } from "next-intl";
import Link from "next/link";
import type { ComponentType } from "react";

import type { QuizQuestion } from "@/lib/types";

export interface QuizResultItem {
  question: QuizQuestion;
  given: string | null;
  correct: boolean;
}

export function isAnswerCorrect(question: QuizQuestion, given: string | null): boolean {
  if (given === null || given.trim() === "") return false;
  if (question.type === "mcq") return question.answerIndex === Number(given);
  if (question.type === "true_false") return String(question.answer) === given;
  const normalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ").replace(",", ".");
  return question.acceptedAnswers.some((a) => normalize(a) === normalize(given));
}

function optionLabel(question: QuizQuestion, given: string | null, t: (k: string) => string): string {
  if (given === null || given.trim() === "") return t("notAnswered");
  if (question.type === "mcq") return question.options[Number(given)] ?? "";
  if (question.type === "true_false") return given === "true" ? t("trueOption") : t("falseOption");
  return given;
}

function correctLabel(question: QuizQuestion, t: (k: string) => string): string {
  if (question.type === "mcq") return question.options[question.answerIndex] ?? "";
  if (question.type === "true_false") return question.answer ? t("trueOption") : t("falseOption");
  return question.acceptedAnswers[0] ?? "";
}

export default function ResultSummary({
  results,
  onRetake,
}: {
  results: QuizResultItem[];
  onRetake: () => void;
}) {
  const t = useTranslations("quiz");
  const correctCount = results.filter((r) => r.correct).length;
  const total = results.length;
  const scorePct = total > 0 ? Math.round((correctCount / total) * 100) : 0;

  const message = scorePct >= 80 ? t("scoreGreat") : scorePct >= 50 ? t("scoreOk") : t("scoreRetry");
  const MessageIcon: ComponentType<{ size?: number; weight?: "fill" }> =
    scorePct >= 80 ? Trophy : scorePct >= 50 ? Target : ArrowsClockwise;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-center gap-5 text-center sm:justify-start sm:text-left">
        <div
          className="relative size-[112px] shrink-0 rounded-full"
          style={{ background: `conic-gradient(var(--primary) ${scorePct}%, var(--surface-2) 0)` }}
        >
          <div className="bg-surface absolute inset-[10px] flex flex-col items-center justify-center rounded-full shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]">
            <span className="font-display text-ink text-[24px] leading-none font-extrabold">
              {scorePct}%
            </span>
          </div>
        </div>
        <div>
          <div className="text-primary inline-flex items-center gap-1.5 text-[13px] font-extrabold">
            <MessageIcon size={16} weight="fill" aria-hidden />
            {message}
          </div>
          <div className="font-display text-ink mt-0.5 text-[18px] font-bold">
            {t("correctCount", { count: correctCount, total })}
          </div>
          <div className="mt-2.5 flex flex-wrap justify-center gap-2.5 sm:justify-start">
            <button type="button" className="btn btn-primary" onClick={onRetake}>
              <ArrowsClockwise size={16} aria-hidden />
              {t("retake")}
            </button>
            <Link href="/" className="btn btn-secondary">
              <HouseSimple size={16} aria-hidden />
              {t("backToDashboard")}
            </Link>
          </div>
        </div>
      </div>

      <div className="flex flex-col">
        {results.map((result, i) => (
          <div
            key={result.question.id}
            className="border-border flex items-start gap-2.5 border-b border-dashed py-3.5 last:border-b-0"
          >
            {result.correct ? (
              <CheckCircle size={19} weight="fill" className="text-green mt-0.5 shrink-0" aria-hidden />
            ) : (
              <XCircle size={19} weight="fill" className="text-red mt-0.5 shrink-0" aria-hidden />
            )}
            <div className="min-w-0 flex-1">
              <div className="text-ink text-[14px] font-extrabold">
                {i + 1}. {result.question.prompt}
              </div>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[12.5px] font-bold">
                <span className={result.correct ? "text-green" : "text-red"}>
                  {t("yourAnswer")}: {optionLabel(result.question, result.given, t)}
                </span>
                {!result.correct && (
                  <span className="text-muted">
                    {t("correctAnswer")}: {correctLabel(result.question, t)}
                  </span>
                )}
              </div>
              <div className="bg-surface-2 text-ink-2 mt-2 rounded-[var(--r-btn)] px-3 py-2 text-[13px]">
                <span className="text-muted font-extrabold">{t("explanation")}: </span>
                {result.question.explanation}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
