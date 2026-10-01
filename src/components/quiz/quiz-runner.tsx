"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import QuestionCard from "@/components/quiz/question-card";
import ResultSummary, {
  isAnswerCorrect,
  type QuizResultItem,
} from "@/components/quiz/result-summary";
import type { Quiz } from "@/lib/types";

export default function QuizRunner({ quiz }: { quiz: Quiz }) {
  const t = useTranslations("quiz");
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<(string | null)[]>(() =>
    quiz.questions.map(() => null),
  );
  const [results, setResults] = useState<QuizResultItem[] | null>(null);

  const total = quiz.questions.length;
  const question = quiz.questions[index];
  const answered = answers[index] !== null;
  const isLast = index === total - 1;

  function setAnswer(value: string) {
    setAnswers((prev) => prev.map((a, i) => (i === index ? value : a)));
  }

  function submit() {
    setResults(
      quiz.questions.map((q, i) => ({
        question: q,
        given: answers[i],
        correct: isAnswerCorrect(q, answers[i]),
      })),
    );
  }

  function retake() {
    setAnswers(quiz.questions.map(() => null));
    setIndex(0);
    setResults(null);
  }

  if (results) {
    return (
      <section className="card mt-4">
        <ResultSummary results={results} onRetake={retake} />
      </section>
    );
  }

  const progressPct = Math.round((index / total) * 100);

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

      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={index === 0}
          onClick={() => setIndex((i) => Math.max(0, i - 1))}
        >
          {t("prev")}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!answered}
          onClick={() => (isLast ? submit() : setIndex((i) => Math.min(total - 1, i + 1)))}
        >
          {isLast ? t("submit") : t("next")}
        </button>
      </div>
    </section>
  );
}
