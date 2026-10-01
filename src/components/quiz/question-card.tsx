"use client";

import { Check, X } from "@phosphor-icons/react/dist/ssr";
import { useTranslations } from "next-intl";

import type { QuizQuestion } from "@/lib/types";

const LETTERS = ["A", "B", "C", "D", "E", "F"];

const OPTION_IDLE =
  "border-border bg-surface text-ink hover:border-primary hover:bg-surface-2";
const OPTION_SELECTED = "border-primary bg-primary-soft text-primary";

export default function QuestionCard({
  question,
  value,
  onChange,
}: {
  question: QuizQuestion;
  value: string | null;
  onChange: (value: string) => void;
}) {
  const t = useTranslations("quiz");

  return (
    <div className="flex flex-col gap-4">
      <div>
        <span className="bg-surface-2 text-muted rounded-full px-2.5 py-1 text-[11.5px] font-extrabold">
          {question.topic}
        </span>
        <p className="font-display text-ink mt-2.5 text-[18px] leading-snug font-bold">
          {question.prompt}
        </p>
      </div>

      {question.type === "mcq" && (
        <div className="flex flex-col gap-2">
          {question.options.map((option, i) => {
            const selected = value === String(i);
            return (
              <button
                key={i}
                type="button"
                aria-pressed={selected}
                onClick={() => onChange(String(i))}
                className={`flex cursor-pointer items-center gap-3 rounded-[var(--r-btn)] border-[1.5px] px-4 py-3 text-left text-[14px] font-bold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft ${
                  selected ? OPTION_SELECTED : OPTION_IDLE
                }`}
              >
                <span
                  className={`flex size-7 shrink-0 items-center justify-center rounded-full text-[12px] font-extrabold ${
                    selected ? "bg-primary text-white" : "bg-surface-2 text-ink-2"
                  }`}
                >
                  {LETTERS[i]}
                </span>
                {option}
              </button>
            );
          })}
        </div>
      )}

      {question.type === "true_false" && (
        <div className="grid grid-cols-2 gap-2.5">
          {[
            { pick: "true", label: t("trueOption"), Icon: Check },
            { pick: "false", label: t("falseOption"), Icon: X },
          ].map(({ pick, label, Icon }) => {
            const selected = value === pick;
            return (
              <button
                key={pick}
                type="button"
                aria-pressed={selected}
                onClick={() => onChange(pick)}
                className={`flex cursor-pointer items-center justify-center gap-2 rounded-[var(--r-btn)] border-[1.5px] px-4 py-3.5 text-[14.5px] font-extrabold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft ${
                  selected ? OPTION_SELECTED : OPTION_IDLE
                }`}
              >
                <Icon size={16} weight="bold" aria-hidden />
                {label}
              </button>
            );
          })}
        </div>
      )}

      {question.type === "fill" && (
        <input
          className="input"
          value={value ?? ""}
          placeholder={t("fillPlaceholder")}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}
