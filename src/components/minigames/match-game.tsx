"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";

import GameResult from "@/components/minigames/game-result";
import { useRoundSession } from "@/components/minigames/use-round-session";
import { MATCH_MIN_PAIRS, buildMatchRound, createRng, type MatchRound } from "@/lib/minigames";

/**
 * Match & Pair: fronts on the left, shuffled backs on the right. Pick one of
 * each; a real pair locks in green, a miss only costs an attempt. The round
 * renders from a state-held seed, so the shuffle is identical on server and
 * client and "play again" just bumps the seed.
 */
export default function MatchGame({
  cards,
  backHref,
}: {
  cards: { front: string; back: string }[];
  backHref?: string;
}) {
  const t = useTranslations("minigames");
  const [seed, setSeed] = useState(0);
  const [matched, setMatched] = useState<string[]>([]);
  const [selectedFront, setSelectedFront] = useState<string | null>(null);
  const [selectedBack, setSelectedBack] = useState<string | null>(null);
  const [attempts, setAttempts] = useState(0);
  const { record, reset } = useRoundSession();

  const round: MatchRound | null = useMemo(
    () => buildMatchRound(cards, createRng(seed)),
    [cards, seed],
  );

  const rebuild = () => {
    setSeed((value) => value + 1);
    setMatched([]);
    setSelectedFront(null);
    setSelectedBack(null);
    setAttempts(0);
    reset();
  };

  if (round === null) {
    return (
      <div className="card text-muted flex items-center justify-center px-6 py-16 text-center text-[13.5px] font-semibold">
        {t("matchEmpty", { count: MATCH_MIN_PAIRS })}
      </div>
    );
  }

  const pairs = round.pairs;
  const finished = matched.length === pairs.length;

  const pick = (front: string | null, back: string | null) => {
    if (finished) return;
    if (front) {
      setSelectedFront(front === selectedFront ? null : front);
      if (selectedBack) setSelectedBack(null);
      return;
    }
    if (back) {
      if (!selectedFront) {
        setSelectedBack(back === selectedBack ? null : back);
        return;
      }
      setSelectedBack(back);
      setAttempts((count) => count + 1);
      const pair = pairs.find((candidate) => candidate.front === selectedFront);
      if (pair && pair.back === back) {
        const nextMatched = [...matched, selectedFront];
        setMatched(nextMatched);
        if (nextMatched.length === pairs.length) record();
      }
      setSelectedFront(null);
      setSelectedBack(null);
    }
  };

  const isBackMatched = (back: string) =>
    matched.some((front) => pairs.find((p) => p.front === front)?.back === back);

  return (
    <div className="card flex flex-col gap-4 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted text-[12.5px] font-extrabold">{t("matchHow")}</span>
        <span className="bg-surface-2 text-muted rounded-full px-2.5 py-0.5 text-[11.5px] font-extrabold">
          {t("progress", { done: matched.length, total: round.pairs.length })}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-2">
          {round.fronts.map((front) => (
            <button
              key={front}
              type="button"
              disabled={matched.includes(front)}
              onClick={() => pick(front, null)}
              className={`min-h-14 cursor-pointer rounded-[var(--r-card)] border px-3 py-2.5 text-left text-[13px] font-bold transition-colors duration-150 disabled:cursor-default ${
                matched.includes(front)
                  ? "border-green-soft bg-green-soft text-green"
                  : selectedFront === front
                    ? "border-primary-soft bg-primary-soft text-ink"
                    : "border-border bg-surface text-ink-2 hover:border-primary-soft"
              }`}
            >
              {front}
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-2">
          {round.backs.map((back) => (
            <button
              key={back}
              type="button"
              disabled={isBackMatched(back)}
              onClick={() => pick(null, back)}
              className={`min-h-14 cursor-pointer rounded-[var(--r-card)] border px-3 py-2.5 text-left text-[13px] font-semibold transition-colors duration-150 disabled:cursor-default ${
                isBackMatched(back)
                  ? "border-green-soft bg-green-soft text-green"
                  : selectedBack === back
                    ? "border-primary-soft bg-primary-soft text-ink"
                    : "border-border bg-surface text-ink-2 hover:border-primary-soft"
              }`}
            >
              {back}
            </button>
          ))}
        </div>
      </div>
      {finished ? (
        <GameResult
          correct={round.pairs.length}
          total={round.pairs.length}
          attempts={attempts}
          onPlayAgain={rebuild}
          backHref={backHref}
        />
      ) : (
        <p className="text-muted text-[12px] font-semibold">{t("attempts", { count: attempts })}</p>
      )}
    </div>
  );
}
