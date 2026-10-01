import {
  ArrowsClockwise,
  BookOpenText,
  Cards,
  Exam,
  GameController,
} from "@phosphor-icons/react/dist/ssr";
import { getTranslations } from "next-intl/server";
import type { ComponentType } from "react";

import SectionCard from "@/components/ui/section-card";
import { daysUntil } from "@/lib/dates";
import type { SessionKind, StudySession } from "@/lib/types";

const KIND_ICON: Record<SessionKind, ComponentType<{ size?: number }>> = {
  lesson: BookOpenText,
  flashcards: Cards,
  quiz: Exam,
  review: ArrowsClockwise,
  minigame: GameController,
};

const KIND_LABEL_KEY: Record<SessionKind, string> = {
  lesson: "kindLesson",
  flashcards: "kindFlashcards",
  quiz: "kindQuiz",
  review: "kindReview",
  minigame: "kindMinigame",
};

export default async function SessionList({
  sessions,
  courseNames,
  className,
}: {
  sessions: StudySession[];
  courseNames: Record<string, string>;
  className?: string;
}) {
  const t = await getTranslations("progress");
  const tCommon = await getTranslations("common");

  return (
    <SectionCard title={t("sessionsTitle")} className={className}>
      <div className="flex flex-col sm:flex-row sm:gap-6">
        {[sessions.slice(0, Math.ceil(sessions.length / 2)), sessions.slice(Math.ceil(sessions.length / 2))].map(
          (column, columnIndex) => (
            <div key={columnIndex} className="flex flex-1 flex-col">
              {column.map((session) => {
                const Icon = KIND_ICON[session.kind];
                const ago = -daysUntil(session.startedAt);
                const when =
                  ago <= 0
                    ? t("sessionToday")
                    : ago === 1
                      ? t("sessionYesterday")
                      : t("sessionDaysAgo", { count: ago });
                return (
                  <div
                    key={session.id}
                    className="border-border flex items-center gap-3 border-b border-dashed py-2.5 last:border-b-0"
                  >
                    <span className="bg-primary-soft text-primary flex size-9 shrink-0 items-center justify-center rounded-[var(--r-btn)]">
                      <Icon size={17} aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-ink text-[13.5px] font-extrabold">
                        {t(KIND_LABEL_KEY[session.kind])}
                        {session.courseId && courseNames[session.courseId] ? (
                          <span className="text-muted font-semibold"> · {courseNames[session.courseId]}</span>
                        ) : null}
                      </div>
                      <div className="text-muted text-[12px] font-semibold">{when}</div>
                    </div>
                    <span className="font-display text-ink-2 shrink-0 text-[13px] font-bold">
                      {tCommon("minutes", { count: session.minutes })}
                    </span>
                  </div>
                );
              })}
            </div>
          ),
        )}
      </div>
    </SectionCard>
  );
}
