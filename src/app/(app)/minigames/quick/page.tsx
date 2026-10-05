import { getTranslations } from "next-intl/server";

import PageHeader from "@/components/ui/page-header";
import QuickGame from "@/components/minigames/quick-game";
import { getDataProvider } from "@/lib/data-provider";

export default async function QuickGamePage() {
  const t = await getTranslations("minigames");
  const provider = getDataProvider();

  // Pool the option-based questions of every course's lesson quizzes; a course
  // that fails to load just contributes nothing.
  const courses = await provider.getCourses();
  const details = await Promise.all(
    courses.map((course) => provider.getCourse(course.id).catch(() => null)),
  );
  const quizIds = details
    .flatMap((detail) =>
      (detail?.lessons ?? []).map((lesson) => lesson.quizId).filter((id): id is string => Boolean(id)),
    )
    .slice(0, 8);
  const quizzes = await Promise.all(
    quizIds.map((id) => provider.getQuizForLesson(id).catch(() => null)),
  );
  const questions = quizzes.flatMap((quiz) => quiz?.questions ?? []);

  return (
    <div>
      <PageHeader title={t("quickTitle")} subtitle={t("quickDesc")} />
      <QuickGame questions={questions} />
    </div>
  );
}
