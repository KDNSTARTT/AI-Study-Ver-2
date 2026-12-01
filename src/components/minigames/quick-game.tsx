"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";

import GameResult from "@/components/minigames/game-result";
import { useRoundSession } from "@/components/minigames/use-round-session";
import { QUICK_MIN_QUESTIONS, buildQuickRound, createRng } from "@/lib/minigames";
import { isAnswerCorrect } from "@/lib/quiz";
import type { QuizQuestion } from "@/lib/types";

/**
 * Quick Challenge: one question at a time, pick an option, see right away
 * whether it was right, move on. Grading reuses the quiz grader, so mcq and
 * true_false behave exactly as they do in a real quiz.
 */
export default function QuickGame({
  questions,
  backHref,
}: {
  questions: QuizQuestion[];
  backHref?: string;
}) {
  const t = useTranslations("minigames");
  const tQuiz = useTranslations("quiz");
  const [seed, setSeed] = useState(0);
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [correctCount, setCorrectCount] = useState(0);
  const { record, reset } = useRoundSession();

  const round: QuizQuestion[] | null = useMemo(
    () => buildQuickRound(questions, createRng(seed)),
    [questions, seed],
  );

  const rebuild = () => {
    setSeed((value) => value + 1);
    setIndex(0);
    setPicked(null);
    setCorrectCount(0);
    reset();
  };

  if (round === null) {
    return (
      <div className="card text-muted flex items-center justify-center px-6 py-16 text-center text-[13.5px] font-semibold">
        {t("quickEmpty", { count: QUICK_MIN_QUESTIONS })}
      </div>
    );
  }

  const pool = round;
  const finished = index >= pool.length;
  const current = finished ? null : pool[index];
  const optionCount = current?.type === "mcq" ? current.options.length : 2;

  const given = (optionIndex: number): string => {
    if (current?.type === "mcq") return String(optionIndex);
    // true_false options render in the fixed [true, false] order.
    return optionIndex === 0 ? "true" : "false";
  };
  const optionLabel = (optionIndex: number): string => {
    if (current?.type === "mcq") return current.options[optionIndex];
    return optionIndex === 0 ? tQuiz("trueOption") : tQuiz("falseOption");
  };

  const pick = (optionIndex: number) => {
    if (!current || picked !== null) return;
    const answer = given(optionIndex);
    setPicked(answer);
    if (isAnswerCorrect(current, answer)) {
      setCorrectCount((count) => count + 1);
    }
  };

  const next = () => {
    if (index + 1 === pool.length) record();
    setPicked(null);
    setIndex((value) => value + 1);
  };

  return (
    <div className="card flex flex-col gap-4 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted text-[12.5px] font-extrabold">{t("quickHow")}</span>
        <span className="bg-surface-2 text-muted rounded-full px-2.5 py-0.5 text-[11.5px] font-extrabold">
          {t("progress", { done: Math.min(index, round.length), total: round.length })}
        </span>
      </div>
      {finished ? (
        <GameResult
          correct={correctCount}
          total={round.length}
          onPlayAgain={rebuild}
          backHref={backHref}
        />
      ) : (
        <>
          <p className="font-display text-ink text-[17px] leading-snug font-bold">
            {current!.prompt}
          </p>
          <div className="flex flex-col gap-2">
            {Array.from({ length: optionCount }, (_, optionIndex) => {
              if (!current) return null;
              const answer = given(optionIndex);
              const isRight = isAnswerCorrect(current, answer);
              const cls =
                picked === null
                  ? "border-border bg-surface text-ink-2 hover:border-primary-soft"
                  : isRight
                    ? "border-green-soft bg-green-soft text-green"
                    : picked === answer
                      ? "border-red-soft bg-red-soft text-red"
                      : "border-border bg-surface text-muted";
              return (
                <button
                  key={optionIndex}
                  type="button"
                  disabled={picked !== null}
                  onClick={() => pick(optionIndex)}
                  className={`min-h-11 cursor-pointer rounded-[var(--r-card)] border px-3.5 py-2.5 text-left text-[13px] font-bold transition-colors duration-150 disabled:cursor-default ${cls}`}
                >
                  {optionLabel(optionIndex)}
                </button>
              );
            })}
          </div>
          {picked !== null && (
            <div className="flex items-center justify-between gap-2">
              {current!.explanation && (
                <p className="text-muted min-w-0 flex-1 text-[12px] font-semibold">
                  {tQuiz("explanation")}: {current!.explanation}
                </p>
              )}
              <button type="button" className="btn btn-primary" onClick={next}>
                {t("next")}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
