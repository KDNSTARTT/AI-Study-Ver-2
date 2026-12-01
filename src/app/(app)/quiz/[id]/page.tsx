import { ArrowLeft, Exam, Sparkle } from "@phosphor-icons/react/dist/ssr";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { notFound } from "next/navigation";

import QuizRunner from "@/components/quiz/quiz-runner";
import { getSessionProvider } from "@/lib/session-profile";
import type { ContentSource, Quiz } from "@/lib/types";

async function loadQuiz(id: string): Promise<Quiz | null> {
  try {
    return await getSessionProvider().getQuiz(id);
  } catch {
    return null;
  }
}

const SOURCE_KEY: Record<ContentSource, string> = {
  ai: "sourceAi",
  manual: "sourceManual",
  ai_edited: "sourceAiEdited",
};

export default async function QuizPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const quiz = await loadQuiz(id);
  if (!quiz) notFound();

  const [t, tCommon] = await Promise.all([
    getTranslations("quiz"),
    getTranslations("common"),
  ]);

  return (
    <div className="mx-auto flex max-w-[760px] flex-col gap-[18px]">
      <Link
        href={`/courses/${quiz.courseId}`}
        className="text-muted hover:text-primary inline-flex w-fit cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 text-[13px] font-extrabold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft"
      >
        <ArrowLeft size={14} aria-hidden />
        {t("backToCourse")}
      </Link>

      <header className="card flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="bg-primary-soft text-primary inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-extrabold">
            <Sparkle size={12} weight="fill" aria-hidden />
            {tCommon(SOURCE_KEY[quiz.source])}
          </span>
          <span className="bg-surface-2 text-muted inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-extrabold">
            <Exam size={12} aria-hidden />
            {t("questions", { count: quiz.questions.length })}
          </span>
        </div>
        <h1 className="font-display text-ink text-[22px] leading-tight font-bold">
          {quiz.title}
        </h1>
      </header>

      <QuizRunner key={`${quiz.id}:${quiz.version}`} quiz={quiz} />
    </div>
  );
}
