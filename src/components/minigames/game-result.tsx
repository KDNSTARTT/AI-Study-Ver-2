"use client";

import { Cards, HouseSimple, Lightning } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { useTranslations } from "next-intl";

import { XP_PER_SESSION_KIND } from "@/lib/gamification";

/**
 * The shared end-of-round panel: score, the XP the recorded minigame session
 * just earned, and the play-again / back-to-hub actions.
 */
export default function GameResult({
  correct,
  total,
  attempts,
  onPlayAgain,
  backHref = "/minigames",
}: {
  correct: number;
  total: number;
  attempts?: number;
  onPlayAgain: () => void;
  /** Back-to-hub link that keeps the URL's course scope. */
  backHref?: string;
}) {
  const t = useTranslations("minigames");

  return (
    <div className="flex flex-col items-center gap-3 py-8 text-center">
      <span className="bg-green-soft text-green flex size-14 items-center justify-center rounded-full">
        <Lightning size={28} weight="fill" aria-hidden />
      </span>
      <h2 className="font-display text-ink text-[18px] font-bold">{t("resultTitle")}</h2>
      <p className="font-display text-ink text-[24px] font-bold">
        {t("correctCount", { count: correct, total })}
      </p>
      {attempts !== undefined && (
        <p className="text-muted text-[13px] font-semibold">{t("attempts", { count: attempts })}</p>
      )}
      <span className="bg-amber-soft text-amber rounded-full px-3 py-1.5 text-[12.5px] font-extrabold">
        {t("xpEarned", { count: XP_PER_SESSION_KIND.minigame })}
      </span>
      <div className="mt-2 flex flex-wrap justify-center gap-2.5">
        <Link href={backHref} className="btn btn-secondary">
          <Cards size={16} aria-hidden />
          {t("backToHub")}
        </Link>
        <button type="button" className="btn btn-primary" onClick={onPlayAgain}>
          <HouseSimple size={16} aria-hidden />
          {t("playAgain")}
        </button>
      </div>
    </div>
  );
}
