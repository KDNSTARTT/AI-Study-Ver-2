"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import QuestionCard from "@/components/quiz/question-card";
import ResultSummary, { type QuizResultItem } from "@/components/quiz/result-summary";
import { submitQuizAttemptAction } from "@/lib/actions/quiz";
import { quizProgressPct } from "@/lib/quiz";
import type { Quiz } from "@/lib/types";

export default function QuizRunner({ quiz }: { quiz: Quiz }) {
  const t = useTranslations("quiz");
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<(string | null)[]>(() =>
    quiz.questions.map(() => null),
  );
  const [results, setResults] = useState<QuizResultItem[] | null>(null);
  const [submitting, startSubmitting] = useTransition();
  const [submitError, setSubmitError] = useState<"quizChanged" | "submitFailed" | null>(null);
  // real elapsed time for the study-session record; a retake starts its own run
  const [startedAt, setStartedAt] = useState(() => Date.now());

  const total = quiz.questions.length;
  const question = quiz.questions[index];
  const answered = answers[index] !== null;
  const isLast = index === total - 1;

  function setAnswer(value: string) {
    setAnswers((prev) => prev.map((a, i) => (i === index ? value : a)));
  }

  function submit() {
    if (submitting) return;
    setSubmitError(null);
    startSubmitting(async () => {
      // the action scores server-side, records the append-only attempt and
      // returns it; the summary renders from that recorded attempt
      const result = await submitQuizAttemptAction(quiz.id, quiz.version, answers, Date.now() - startedAt);
      if (!result.ok) {
        setSubmitError(result.error === "quizChanged" ? "quizChanged" : "submitFailed");
        return;
      }
      setResults(
        result.attempt.perQuestion.flatMap((perQuestion) => {
          const question = quiz.questions.find((q) => q.id === perQuestion.questionId);
          return question ? [{ question, given: perQuestion.given, correct: perQuestion.correct }] : [];
        }),
      );
    });
  }

  function retake() {
    setAnswers(quiz.questions.map(() => null));
    setIndex(0);
    setResults(null);
    setStartedAt(Date.now());
  }

  if (results) {
    return (
      <section className="card mt-4">
        <ResultSummary results={results} onRetake={retake} />
      </section>
    );
  }

  const progressPct = quizProgressPct(index, total);

  return (
    <section className="card mt-4 flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <span className="text-muted text-[12.5px] font-extrabold">
          {t("questionOf", { current: index + 1, total })}
        </span>
        <div className="bg-surface-2 h-2 overflow-hidden rounded-full">
          <div
            className="bg-primary h-full rounded-full transition-[width] duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {question && <QuestionCard question={question} value={answers[index]} onChange={setAnswer} />}

      {submitError && (
        <p role="alert" className="text-red text-[12.5px] font-bold">{t(submitError)}</p>
      )}

      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={index === 0}
          onClick={() => setIndex((i) => Math.max(0, i - 1))}
        >
          {t("prev")}
        </button>
        {submitError === "quizChanged" ? (
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
            {t("reloadQuiz")}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            disabled={!answered || submitting}
            onClick={() => (isLast ? submit() : setIndex((i) => Math.min(total - 1, i + 1)))}
          >
            {isLast ? (submitting ? t("submitting") : t("submit")) : t("next")}
          </button>
        )}
      </div>
    </section>
  );
}
