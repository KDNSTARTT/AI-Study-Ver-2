"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";

import GameResult from "@/components/minigames/game-result";
import { useRoundSession } from "@/components/minigames/use-round-session";
import { GAP_MIN_ITEMS, buildGapRound, createRng, isGapCorrect, type GapItem } from "@/lib/minigames";

/**
 * Fill the Gap: one item at a time — the flashcard front as context, the back
 * with its longest word blanked. Wrong guesses only cost another attempt;
 * the round ends when every item is solved.
 */
export default function GapGame({
  cards,
  backHref,
}: {
  cards: { front: string; back: string }[];
  backHref?: string;
}) {
  const t = useTranslations("minigames");
  const [seed, setSeed] = useState(0);
  const [index, setIndex] = useState(0);
  const [draft, setDraft] = useState("");
  const [attempts, setAttempts] = useState(0);
  const { record, reset } = useRoundSession();

  const items: GapItem[] | null = useMemo(
    () => buildGapRound(cards, createRng(seed)),
    [cards, seed],
  );

  const rebuild = () => {
    setSeed((value) => value + 1);
    setIndex(0);
    setDraft("");
    setAttempts(0);
    reset();
  };

  if (items === null) {
    return (
      <div className="card text-muted flex items-center justify-center px-6 py-16 text-center text-[13.5px] font-semibold">
        {t("gapEmpty", { count: GAP_MIN_ITEMS })}
      </div>
    );
  }

  const list = items;
  const finished = index >= list.length;
  const current = finished ? null : list[index];

  const check = () => {
    if (!current || draft.trim() === "") return;
    setAttempts((count) => count + 1);
    if (isGapCorrect(current, draft)) {
      if (index + 1 === list.length) record();
      setIndex((next) => next + 1);
      setDraft("");
    }
  };

  return (
    <div className="card flex flex-col gap-4 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted text-[12.5px] font-extrabold">{t("gapHow")}</span>
        <span className="bg-surface-2 text-muted rounded-full px-2.5 py-0.5 text-[11.5px] font-extrabold">
          {t("progress", { done: Math.min(index, items.length), total: items.length })}
        </span>
      </div>
      {finished ? (
        <GameResult
          correct={items.length}
          total={items.length}
          attempts={attempts}
          onPlayAgain={rebuild}
          backHref={backHref}
        />
      ) : (
        <>
          <div className="bg-surface-2 text-muted rounded-[var(--r-card)] px-3.5 py-2.5 text-[12.5px] font-bold">
            {current!.front}
          </div>
          <p className="font-display text-ink text-[17px] leading-relaxed font-bold">
            {current!.prompt}
          </p>
          <form
            className="flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              check();
            }}
          >
            <input
              type="text"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={t("gapPlaceholder")}
              aria-label={t("gapPlaceholder")}
              maxLength={120}
              className="border-border bg-surface text-ink placeholder:text-muted min-w-0 flex-1 rounded-[var(--r-btn)] border px-3 py-2.5 text-[13.5px] font-semibold focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft"
            />
            <button
              type="submit"
              disabled={draft.trim().length === 0}
              className="btn btn-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t("gapCheck")}
            </button>
          </form>
        </>
      )}
    </div>
  );
}
