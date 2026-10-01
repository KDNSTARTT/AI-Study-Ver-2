import { useTranslations } from "next-intl";
import {
  ArrowRight,
  Cards,
  Exam,
  ListChecks,
  PuzzlePiece,
} from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import type { ComponentType } from "react";

import type { ReviewSuggestion } from "@/lib/types";

const KIND_ICON: Record<ReviewSuggestion["kind"], ComponentType<{ size?: number; weight?: "fill" | "regular" }>> = {
  due_cards: Cards,
  gap: PuzzlePiece,
  retake_quiz: Exam,
  task: ListChecks,
};

const KIND_LABEL_KEY: Record<ReviewSuggestion["kind"], string> = {
  due_cards: "kindDueCards",
  gap: "kindGap",
  retake_quiz: "kindRetakeQuiz",
  task: "kindTask",
};

export default function ReviewSuggestionList({ suggestions }: { suggestions: ReviewSuggestion[] }) {
  const t = useTranslations("review");

  return (
    <div className="flex flex-col">
      {suggestions.map((suggestion) => {
        const Icon = KIND_ICON[suggestion.kind];
        return (
          <Link
            key={suggestion.id}
            href={suggestion.href}
            className="group focus-visible:ring-primary-soft -mx-2 flex items-start gap-3.5 rounded-[var(--r-btn)] px-2 py-3 transition-colors duration-150 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-[3.5px]"
          >
            <span className="bg-primary-soft text-primary mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-[var(--r-btn)]">
              <Icon size={19} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="text-primary block text-[11px] font-extrabold tracking-[0.5px] uppercase">
                {t(KIND_LABEL_KEY[suggestion.kind])}
              </span>
              <span className="text-ink mt-0.5 block truncate text-[14px] font-extrabold">
                {suggestion.title}
              </span>
              <span className="text-muted mt-0.5 block text-[12.5px] font-semibold">
                {suggestion.reason}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-2 pt-1">
              <span className="text-muted text-[12px] font-bold whitespace-nowrap">
                {suggestion.meta}
              </span>
              <ArrowRight
                size={15}
                aria-hidden
                className="text-primary opacity-0 transition-opacity duration-150 group-hover:opacity-100"
              />
            </span>
          </Link>
        );
      })}
    </div>
  );
}
