import { useTranslations } from "next-intl";
import {
  ArrowRight,
  Cards,
  ClockClockwise,
  Exam,
  ListChecks,
  PuzzlePiece,
} from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import type { ComponentType } from "react";

import type { ReviewSuggestion } from "@/lib/types";

type IconComponent = ComponentType<{ size?: number; weight?: "fill" | "regular" }>;

const KIND_ICON: Record<ReviewSuggestion["kind"], IconComponent> = {
  due_cards: Cards,
  gap: PuzzlePiece,
  retake_quiz: Exam,
  stale: ClockClockwise,
  task: ListChecks,
};

const KIND_LABEL_KEY: Record<ReviewSuggestion["kind"], string> = {
  due_cards: "kindDueCards",
  gap: "kindGap",
  retake_quiz: "kindRetakeQuiz",
  stale: "kindStale",
  task: "kindTask",
};

// Suggestions carry data only; title/reason/meta render from the catalog
// templates for the kind, with the suggestion's values interpolated.
const KIND_TITLE_KEY: Record<ReviewSuggestion["kind"], string> = {
  due_cards: "dueCardsTitle",
  gap: "gapTitle",
  retake_quiz: "retakeQuizTitle",
  stale: "staleTitle",
  task: "taskTitle",
};

const KIND_REASON_KEY: Record<ReviewSuggestion["kind"], string> = {
  due_cards: "dueCardsReason",
  gap: "gapReason",
  retake_quiz: "retakeQuizReason",
  stale: "staleReason",
  task: "taskReason",
};

const KIND_META_KEY: Record<ReviewSuggestion["kind"], string> = {
  due_cards: "dueCardsMeta",
  gap: "gapMeta",
  retake_quiz: "retakeQuizMeta",
  stale: "staleMeta",
  task: "taskMeta",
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
                {t(KIND_TITLE_KEY[suggestion.kind], suggestion.values)}
              </span>
              <span className="text-muted mt-0.5 block text-[12.5px] font-semibold">
                {t(KIND_REASON_KEY[suggestion.kind], suggestion.values)}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-2 pt-1">
              <span className="text-muted text-[12px] font-bold whitespace-nowrap">
                {t(KIND_META_KEY[suggestion.kind], suggestion.values)}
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
