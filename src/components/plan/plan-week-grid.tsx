"use client";

import {
  ArrowsClockwise,
  BookOpenText,
  Cards,
  CaretLeft,
  CaretRight,
  Check,
  Exam,
  Plus,
} from "@phosphor-icons/react/dist/ssr";
import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { ComponentType } from "react";

import { setPlanEntryStatusAction } from "@/lib/actions/plan";
import { studyPlanDate, studyPlanDay } from "@/lib/study-plan";
import type { Course, PlanActivity, StudyPlanEntry, StudyPlanTarget } from "@/lib/types";

import PlanEntryDialog, { PLAN_ACTIVITY_LABELS } from "./plan-entry-dialog";

const ACTIVITY_ICON: Record<PlanActivity, ComponentType<{ size?: number }>> = {
  lesson: BookOpenText,
  flashcards: Cards,
  quiz: Exam,
  review: ArrowsClockwise,
};

const AUTOMATIC_LABELS = {
  lesson: "completedLesson",
  flashcards: "completedFlashcards",
  quiz: "completedQuiz",
  review: "statusDone",
} as const;

function activityHref(entry: StudyPlanEntry) {
  if (!entry.targetId) return null;
  const id = encodeURIComponent(entry.targetId);
  if (entry.activity === "quiz") return `/quiz/${id}`;
  if (entry.activity === "lesson") return `/lessons/${id}`;
  if (entry.activity === "flashcards" && entry.courseId) {
    return `/review/flashcards?${new URLSearchParams({ course: entry.courseId, lesson: entry.targetId })}`;
  }
  return null;
}

const CARD_CLASS: Record<StudyPlanEntry["status"], string> = {
  planned: "border-border bg-surface",
  done: "border-transparent bg-green-soft",
  missed: "border-transparent bg-red-soft",
};

export default function PlanWeekGrid({ entries, courses, targets }: {
  entries: StudyPlanEntry[];
  courses: Course[];
  targets: StudyPlanTarget[];
}) {
  const t = useTranslations("plan");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [editing, setEditing] = useState<StudyPlanEntry | "new" | null>(null);
  const [anchor, setAnchor] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const today = studyPlanDay(new Date());
  const anchorDate = studyPlanDate(anchor ?? today);
  const columns = Array.from({ length: 7 }, (_, i) => {
    const day = new Date(anchorDate);
    day.setUTCDate(day.getUTCDate() + i - 2);
    return day;
  });
  // Weekday labels come from the catalog: Node and Chrome disagree on the
  // Intl short form for vi ("Thứ 3" vs "Th 3"), which breaks hydration.
  const dayFormat = new Intl.DateTimeFormat(locale, { day: "numeric", timeZone: "UTC" });
  const rangeFormat = new Intl.DateTimeFormat(locale, { day: "numeric", month: "numeric", timeZone: "UTC" });

  function moveWeek(amount: number) {
    const next = new Date(anchorDate);
    next.setUTCDate(next.getUTCDate() + amount * 7);
    setAnchor(studyPlanDay(next));
  }

  function saved(date: string) {
    if (!columns.some((day) => studyPlanDay(day) === date)) {
      setAnchor(date);
    }
    setEditing(null);
    router.refresh();
  }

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
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-ghost" aria-label={t("previousWeek")} onClick={() => moveWeek(-1)}>
            <CaretLeft size={16} aria-hidden />
          </button>
          <span className="text-ink-2 text-[13px] font-bold">{rangeFormat.formatRange(columns[0], columns[6])}</span>
          <button type="button" className="btn btn-ghost" aria-label={t("nextWeek")} onClick={() => moveWeek(1)}>
            <CaretRight size={16} aria-hidden />
          </button>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setEditing("new")}>
          <Plus size={16} aria-hidden />
          {t("addEntry")}
        </button>
      </div>
      <div className="overflow-x-auto pb-1">
        <div className="grid min-w-[910px] grid-cols-7 gap-3">
          {columns.map((day) => {
            const scheduledDay = studyPlanDay(day);
            const isToday = scheduledDay === today;
            const dayEntries = entries.filter((entry) => (entry.calendarDay ?? studyPlanDay(new Date(entry.date))) === scheduledDay);
            return (
              <div key={day.toISOString()} className="flex min-w-0 flex-col gap-2">
                <div className="bg-surface-2/60 flex items-center justify-between gap-1 rounded-[var(--r-btn)] px-2.5 py-2">
                  <span
                    className={`font-display text-[13px] font-bold ${isToday ? "text-primary" : "text-ink-2"}`}
                  >
                    {t(`wd${day.getUTCDay()}`)}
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
                    const href = activityHref(entry);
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
                            {t(PLAN_ACTIVITY_LABELS[entry.activity])}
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

                        {entry.completedAutomatically ? (
                          <p className="text-green mt-auto flex items-start gap-1 text-[11px] font-bold">
                            <Check size={12} className="shrink-0" aria-hidden />
                            {t(AUTOMATIC_LABELS[entry.activity])}
                          </p>
                        ) : entry.status === "missed" ? (
                          <span className="text-red mt-auto text-[11px] font-extrabold">
                            {t("statusMissed")}
                          </span>
                        ) : !href && (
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
                                {t("markPlanned")}
                              </>
                            ) : (
                              t("markDone")
                            )}
                          </button>
                        )}
                        {(href || entry.status !== "done") && (
                          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                            {href && (
                              <Link href={href} className="text-primary hover:underline focus-visible:ring-primary-soft rounded px-1 focus-visible:ring-2">
                                {t("openActivity")}
                              </Link>
                            )}
                            {entry.status !== "done" && (
                              <button type="button" className="text-muted hover:text-ink focus-visible:ring-primary-soft cursor-pointer rounded px-1 focus-visible:ring-2"
                                onClick={() => setEditing(entry)}>
                                {t("editEntry")}
                              </button>
                            )}
                          </div>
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
      {editing && (
        <PlanEntryDialog
          entry={editing === "new" ? undefined : editing}
          defaultDate={anchor ?? today}
          courses={courses}
          targets={targets}
          onClose={() => setEditing(null)}
          onSave={saved}
        />
      )}
    </div>
  );
}
