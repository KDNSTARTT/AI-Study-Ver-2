import { getTranslations } from "next-intl/server";

import PageHeader from "@/components/ui/page-header";
import QuickGame from "@/components/minigames/quick-game";
import { getSessionProvider } from "@/lib/session-profile";

export default async function QuickGamePage() {
  const t = await getTranslations("minigames");
  const provider = getSessionProvider();

  // Pool the option-based questions of every course's lesson quizzes; a course
  // that fails to load just contributes nothing. getQuizForLesson looks the
  // quiz up by the LESSON's id, not the quiz id.
  const courses = await provider.getCourses();
  const details = await Promise.all(
    courses.map((course) => provider.getCourse(course.id).catch(() => null)),
  );
  const lessonIds = details
    .flatMap((detail) =>
      (detail?.lessons ?? []).map((lesson) => lesson.id).filter((id): id is string => Boolean(id)),
    )
    .slice(0, 8);
  const quizzes = await Promise.all(
    lessonIds.map((id) => provider.getQuizForLesson(id).catch(() => null)),
  );
  const questions = quizzes.flatMap((quiz) => quiz?.questions ?? []);

  return (
    <div>
      <PageHeader title={t("quickTitle")} subtitle={t("quickDesc")} />
      <QuickGame questions={questions} />
    </div>
  );
}
