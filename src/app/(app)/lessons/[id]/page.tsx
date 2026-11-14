import { ArrowLeft, Cards, Exam, Sparkle, Timer } from "@phosphor-icons/react/dist/ssr";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { notFound } from "next/navigation";

import LessonBody from "@/components/lessons/lesson-body";
import LessonFlashcards from "@/components/lessons/lesson-flashcards";
import LessonQuiz from "@/components/lessons/lesson-quiz";
import LessonReadTracker from "@/components/lessons/lesson-read-tracker";
import { getSessionProvider } from "@/lib/session-profile";
import type { ContentSource, Lesson } from "@/lib/types";

async function loadLesson(id: string): Promise<Lesson | null> {
  try {
    return await getSessionProvider().getLesson(id);
  } catch {
    return null;
  }
}

const SOURCE_KEY: Record<ContentSource, string> = {
  ai: "sourceAi",
  manual: "sourceManual",
  ai_edited: "sourceAiEdited",
};

export default async function LessonPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string }>;
}) {
  const { id } = await params;
  const { from } = await searchParams;
  const lesson = await loadLesson(id);
  if (!lesson) notFound();

  const [materials, cards, quiz, t, tCommon] = await Promise.all([
    getSessionProvider().getMaterials(lesson.courseId),
    getSessionProvider().getLessonFlashcards(lesson.id),
    getSessionProvider().getQuizForLesson(lesson.id),
    getTranslations("lessons"),
    getTranslations("common"),
  ]);
  const materialName = materials.find((m) => m.id === lesson.materialId)?.name;

  // Back follows where the user came from: the course detail passes ?from=course,
  // the Lessons list (sidebar) does not, so it returns to /lessons.
  const fromCourse = from === "course";
  const backHref = fromCourse ? `/courses/${lesson.courseId}` : "/lessons";
  const backLabel = fromCourse ? t("backToCourse") : t("backToLessons");

  return (
    <div className="flex flex-col gap-[18px]">
      <LessonReadTracker courseId={lesson.courseId} />

      <Link
        href={backHref}
        className="text-muted hover:text-primary inline-flex w-fit cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 text-[13px] font-extrabold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft"
      >
        <ArrowLeft size={14} aria-hidden />
        {backLabel}
      </Link>

      <header className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span
            title={t("aiEditHint")}
            className="bg-primary-soft text-primary inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-extrabold"
          >
            <Sparkle size={12} weight="fill" aria-hidden />
            {tCommon(SOURCE_KEY[lesson.source])}
          </span>
          {materialName && (
            <span className="bg-surface-2 text-muted rounded-full px-2.5 py-1 text-[11.5px] font-extrabold">
              {t("fromMaterial")}: {materialName}
            </span>
          )}
        </div>

        <h1 className="font-display text-ink text-[22px] leading-tight font-bold">
          {lesson.title}
        </h1>
        <p className="text-ink-2 text-[14px] font-semibold">{lesson.summary}</p>

        <div className="mt-1 flex flex-wrap items-center gap-2">
          <span className="bg-surface-2 text-ink-2 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-extrabold">
            <Timer size={14} aria-hidden />
            {tCommon("minutes", { count: lesson.estimatedMinutes })}
          </span>
          <span className="bg-surface-2 text-ink-2 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-extrabold">
            <Cards size={14} aria-hidden />
            {t("cardCount", { count: lesson.flashcardCount })}
          </span>
          <div className="ml-auto flex flex-wrap gap-2.5">
            <Link href="/review/flashcards" className="btn btn-primary">
              <Cards size={16} aria-hidden />
              {t("studyCta")}
            </Link>
            {lesson.quizId && (
              <Link href={`/quiz/${lesson.quizId}`} className="btn btn-secondary">
                <Exam size={16} aria-hidden />
                {t("quizCta")}
              </Link>
            )}
          </div>
        </div>
      </header>

      <LessonBody lesson={lesson} />

      <LessonFlashcards lessonId={lesson.id} cards={cards} />

      <LessonQuiz lessonId={lesson.id} quiz={quiz} />
    </div>
  );
}
