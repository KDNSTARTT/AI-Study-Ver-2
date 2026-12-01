import { getTranslations } from "next-intl/server";

import CourseScope from "@/components/minigames/course-scope";
import PageHeader from "@/components/ui/page-header";
import QuickGame from "@/components/minigames/quick-game";
import { firstCourseParam } from "@/lib/minigames";
import { getSessionProvider } from "@/lib/session-profile";

export default async function QuickGamePage({
  searchParams,
}: {
  searchParams: Promise<{ course?: string | string[] }>;
}) {
  const { course } = await searchParams;
  const provider = getSessionProvider();
  const [courses, t] = await Promise.all([provider.getCourses(), getTranslations("minigames")]);

  // Resolve the supplied course against the signed-in learner's courses: an
  // unavailable id (removed, or owned by another account) serves no content.
  const requested = firstCourseParam(course);
  const selected = requested ? courses.find((c) => c.id === requested) : undefined;
  const backHref = requested ? `/minigames?course=${encodeURIComponent(requested)}` : "/minigames";

  let content;
  if (requested && !selected) {
    content = (
      <div className="card text-muted flex items-center justify-center px-6 py-16 text-center text-[13.5px] font-semibold">
        {t("unavailableScope")}
      </div>
    );
  } else {
    // Pool the option-based questions of the eligible lessons; the course
    // filter applies BEFORE the eight-lesson lookup limit, so a chosen course
    // reaches its own first eight lessons. All courses keeps the existing
    // flat list. getQuizForLesson looks the quiz up by the LESSON's id, not
    // the quiz id, and a failing course just contributes nothing.
    const details = selected
      ? [await provider.getCourse(selected.id).catch(() => null)]
      : await Promise.all(courses.map((c) => provider.getCourse(c.id).catch(() => null)));
    const lessonIds = details
      .flatMap((detail) =>
        (detail?.lessons ?? []).map((lesson) => lesson.id).filter((id): id is string => Boolean(id)),
      )
      .slice(0, 8);
    const quizzes = await Promise.all(
      lessonIds.map((id) => provider.getQuizForLesson(id).catch(() => null)),
    );
    const questions = quizzes.flatMap((quiz) => quiz?.questions ?? []);
    content = <QuickGame key={selected?.id ?? "all"} questions={questions} backHref={backHref} />;
  }

  return (
    <div>
      <PageHeader title={t("quickTitle")} subtitle={t("quickDesc")} />
      <CourseScope
        basePath="/minigames/quick"
        scope={requested}
        courses={courses.map((c) => ({ id: c.id, name: c.name }))}
      />
      <div className="mt-4">{content}</div>
    </div>
  );
}
