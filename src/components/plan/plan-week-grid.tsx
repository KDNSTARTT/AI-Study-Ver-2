"use client";

import {
  ArrowsClockwise,
  BookOpenText,
  Cards,
  Check,
  Exam,
} from "@phosphor-icons/react/dist/ssr";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { ComponentType } from "react";

import { setPlanEntryStatusAction } from "@/lib/actions/plan";
import type { PlanActivity, StudyPlanEntry } from "@/lib/types";

const ACTIVITY_ICON: Record<PlanActivity, ComponentType<{ size?: number }>> = {
  lesson: BookOpenText,
  flashcards: Cards,
  quiz: Exam,
  review: ArrowsClockwise,
};

const ACTIVITY_LABEL_KEY: Record<PlanActivity, string> = {
  lesson: "activityLesson",
  flashcards: "activityFlashcards",
  quiz: "activityQuiz",
  review: "activityReview",
};

const CARD_CLASS: Record<StudyPlanEntry["status"], string> = {
  planned: "border-border bg-surface",
  done: "border-transparent bg-green-soft",
  missed: "border-transparent bg-red-soft",
};

function dayKey(dateIso: string): string {
  return new Date(dateIso).toDateString();
}

export default function PlanWeekGrid({ entries }: { entries: StudyPlanEntry[] }) {
  const t = useTranslations("plan");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const today = new Date();
  const columns = Array.from({ length: 7 }, (_, i) => {
    const day = new Date();
    day.setDate(day.getDate() + i - 2);
    return day;
  });
  // Weekday labels come from the catalog: Node and Chrome disagree on the
  // Intl short form for vi ("Thứ 3" vs "Th 3"), which breaks hydration.
  const dayFormat = new Intl.DateTimeFormat(locale, { day: "numeric" });

  function toggle(entry: StudyPlanEntry) {
    if (pendingId) return;
    const next = entry.status === "done" ? "planned" : "done";
    setPendingId(entry.id);
    startTransition(async () => {
      await setPlanEntryStatusAction(entry.id, next);
      setPendingId(null);
      router.refresh();
    });
  }

  return (
    <div className="overflow-x-auto pb-1">
      <div className="grid min-w-[910px] grid-cols-7 gap-3">
        {columns.map((day) => {
          const isToday = day.toDateString() === today.toDateString();
          const dayEntries = entries.filter((e) => dayKey(e.date) === day.toDateString());
          return (
            <div key={day.toISOString()} className="flex min-w-0 flex-col gap-2">
              <div className="bg-surface-2/60 flex items-center justify-between gap-1 rounded-[var(--r-btn)] px-2.5 py-2">
                <span
                  className={`font-display text-[13px] font-bold ${isToday ? "text-primary" : "text-ink-2"}`}
                >
                  {t(`wd${day.getDay()}`)}
                </span>
                <span className="flex items-center gap-1">
                  {isToday && (
                    <span className="bg-primary-soft text-primary rounded-full px-2 py-0.5 text-[10px] font-extrabold">
                      {t("today")}
                    </span>
                  )}
                  <span className="text-muted font-display text-[13px] font-bold">
                    {dayFormat.format(day)}
                  </span>
                </span>
              </div>

              {dayEntries.length === 0 ? (
                <div className="border-border text-muted flex min-h-[60px] items-center justify-center rounded-[var(--r-core)] border border-dashed px-2 py-3 text-center text-[11px] font-bold">
                  {t("empty")}
                </div>
              ) : (
                dayEntries.map((entry) => {
                  const Icon = ACTIVITY_ICON[entry.activity];
                  return (
                    <div
                      key={entry.id}
                      className={`flex flex-col gap-1.5 rounded-[var(--r-core)] border p-2.5 ${CARD_CLASS[entry.status]} ${
                        pendingId === entry.id ? "opacity-60" : ""
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-[10.5px] font-extrabold uppercase tracking-[0.3px]">
                        <Icon size={13} aria-hidden />
                        <span className={entry.status === "done" ? "text-green" : "text-primary"}>
                          {t(ACTIVITY_LABEL_KEY[entry.activity])}
                        </span>
                        <span className="text-muted ml-auto font-bold normal-case">
                          {tCommon("minutes", { count: entry.plannedMinutes })}
                        </span>
                      </div>
                      <span
                        className={`text-[12.5px] leading-snug font-extrabold ${
                          entry.status === "done"
                            ? "text-green line-through"
                            : entry.status === "missed"
                              ? "text-red line-through"
                              : "text-ink"
                        }`}
                      >
                        {entry.title}
                      </span>

                      {entry.status === "missed" ? (
                        <span className="text-red mt-auto text-[11px] font-extrabold">
                          {t("statusMissed")}
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={pendingId === entry.id}
                          onClick={() => toggle(entry)}
                          className={`mt-auto inline-flex cursor-pointer items-center gap-1 self-start rounded px-1 py-0.5 text-[11px] font-extrabold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft ${
                            entry.status === "done"
                              ? "text-muted hover:bg-surface hover:text-ink"
                              : "text-green hover:bg-green-soft"
                          }`}
                        >
                          {entry.status === "done" ? (
                            <>
                              <Check size={12} weight="bold" aria-hidden />
                              {t("statusDone")}
                            </>
                          ) : (
                            t("markDone")
                          )}
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
