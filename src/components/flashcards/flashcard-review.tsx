"use client";

import {
  ArrowsCounterClockwise,
  Cards,
  Check,
  HandTap,
  HouseSimple,
  Lightning,
  TrendDown,
  Trophy,
} from "@phosphor-icons/react/dist/ssr";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import type { ComponentType, ReactNode } from "react";

import { rateFlashcardAction } from "@/lib/actions/flashcards";
import { recordStudySessionAction } from "@/lib/actions/sessions";
import type { Flashcard, SrsRating } from "@/lib/types";

const RATINGS: SrsRating[] = ["again", "hard", "good", "easy"];

const RATING_LABEL_KEY: Record<SrsRating, string> = {
  again: "rateAgain",
  hard: "rateHard",
  good: "rateGood",
  easy: "rateEasy",
};

// Good is the single accent (clay primary); the other three carry functional
// SRS meaning only.
const RATING_CLASS: Record<SrsRating, string> = {
  again: "btn-danger shadow-[0_2px_6px_rgba(42,33,25,0.06),inset_0_-2px_0_rgba(42,33,25,0.05)]",
  hard: "bg-amber-soft text-amber shadow-[0_2px_6px_rgba(42,33,25,0.06),inset_0_-2px_0_rgba(42,33,25,0.05)] hover:brightness-[0.97]",
  good: "btn-primary",
  easy: "btn-secondary",
};

const RATING_ICON: Record<SrsRating, ComponentType<{ size?: number; weight?: "fill" | "regular" }>> = {
  again: ArrowsCounterClockwise,
  hard: TrendDown,
  good: Check,
  easy: Lightning,
};

export default function FlashcardReview({
  cards,
  courseNames,
  emptyState,
}: {
  cards: Flashcard[];
  courseNames: Record<string, string>;
  emptyState: ReactNode;
}) {
  const t = useTranslations("flashcards");
  const router = useRouter();
  // Keep the round once a card is rated. A server refresh may remove rated
  // cards from the due list before the learner leaves the round.
  const [round, setRound] = useState<{ cards: Flashcard[]; queue: Flashcard[] } | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [startedAt, setStartedAt] = useState(() => performance.now());
  const [restarting, startRestarting] = useTransition();
  const completion = useRef<Promise<unknown> | null>(null);
  const roundCards = round?.cards ?? cards;
  const queue = round?.queue ?? cards;
  const total = roundCards.length;
  const current = queue[0];
  const doneCount = total - queue.length;

  function rate(rating: SrsRating, ratedAt: number) {
    if (!current || !flipped) return;
    const ratingSaved = rateFlashcardAction(current.id, rating).catch(() => {});
    const remaining = queue.slice(1);
    if (rating === "again") remaining.push(current);
    setRound({ cards: roundCards, queue: remaining });
    setFlipped(false);

    if (remaining.length === 0 && !completion.current) {
      const elapsed = Math.max(1, ratedAt - startedAt);
      const courseId = roundCards.every((card) => card.courseId === current.courseId)
        ? current.courseId
        : undefined;
      completion.current = ratingSaved
        .then(() => recordStudySessionAction("review", elapsed, courseId))
        .catch(() => {});
    }
  }

  function reviewAgain() {
    startRestarting(async () => {
      await completion.current;
      completion.current = null;
      startRestarting(() => {
        router.refresh();
        setStartedAt(performance.now());
        setRound(null);
      });
    });
  }

  if (!current) {
    if (!round) return emptyState;

    return (
      <section className="card mt-4 flex flex-col items-center gap-3 py-12 text-center">
        <span className="bg-green-soft text-green flex size-14 items-center justify-center rounded-full">
          <Trophy size={28} weight="fill" aria-hidden />
        </span>
        <h2 className="font-display text-ink text-[18px] font-bold">{t("done")}</h2>
        <div className="mt-2 flex flex-wrap justify-center gap-2.5">
          <Link href="/" className="btn btn-secondary">
            <HouseSimple size={16} aria-hidden />
            {t("backToDashboard")}
          </Link>
          <button type="button" className="btn btn-primary" onClick={reviewAgain} disabled={restarting}>
            <Cards size={16} aria-hidden />
            {t("reviewAgain")}
          </button>
        </div>
      </section>
    );
  }

  const progressPct = total > 0 ? Math.round((doneCount / total) * 100) : 0;

  return (
    <div className="mt-4 flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted text-[12.5px] font-extrabold">
            {t("cardOf", { done: doneCount, total })}
          </span>
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="bg-surface-2 text-muted max-w-[220px] truncate rounded-full px-2.5 py-0.5 text-[11.5px] font-extrabold">
              {current.topic}
            </span>
            <span className="bg-surface-2 text-muted shrink-0 rounded-full px-2.5 py-0.5 text-[11.5px] font-extrabold">
              {courseNames[current.courseId]}
            </span>
          </span>
        </div>
        <div className="bg-surface-2 h-2 overflow-hidden rounded-full">
          <div
            className="bg-primary h-full rounded-full transition-[width] duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      <div className="rounded-[var(--r-card)] border border-[#DCCBB4] bg-[linear-gradient(150deg,#FAE9DB_0%,#FDF6EC_55%,#FCF3E2_100%)] p-2 shadow-[var(--shadow-card)]">
        <div className="[perspective:1200px]">
          {/* key remounts the card on advance: the next card appears face-up
              instantly instead of visibly flipping back to the front */}
          <button
            key={current.id}
            type="button"
            aria-pressed={flipped}
            onClick={() => setFlipped((f) => !f)}
            className={`relative block h-[300px] w-full cursor-pointer transition-transform duration-500 [transform-style:preserve-3d] md:h-[330px] ${
              flipped ? "[transform:rotateY(180deg)]" : ""
            }`}
          >
            <span className="backface-hidden absolute inset-0 flex flex-col items-center justify-center gap-5 rounded-[var(--r-core)] bg-white px-8 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]">
              <span className="font-display text-ink max-w-[640px] text-[25px] leading-snug font-bold">
                {current.front}
              </span>
            </span>
            <span className="backface-hidden absolute inset-0 flex flex-col items-center justify-center gap-5 rounded-[var(--r-core)] bg-white px-10 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] [transform:rotateY(180deg)]">
              <span className="text-ink max-h-[210px] overflow-y-auto text-[17.5px] leading-relaxed font-bold">
                {current.back}
              </span>
            </span>
          </button>
        </div>
      </div>

      {flipped ? (
        <div className="mx-auto grid w-full max-w-[640px] grid-cols-2 gap-2.5 sm:grid-cols-4">
          {RATINGS.map((rating) => {
            const Icon = RATING_ICON[rating];
            return (
              <button
                key={rating}
                type="button"
                onClick={(event) => rate(rating, event.timeStamp)}
                className={`btn ${RATING_CLASS[rating]}`}
              >
                <Icon size={16} aria-hidden />
                {t(RATING_LABEL_KEY[rating])}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="flex justify-center">
          <button type="button" className="btn btn-primary" onClick={() => setFlipped(true)}>
            <HandTap size={16} aria-hidden />
            {t("flipCta")}
          </button>
        </div>
      )}
    </div>
  );
}
