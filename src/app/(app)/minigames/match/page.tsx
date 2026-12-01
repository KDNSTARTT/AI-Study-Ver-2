import { getTranslations } from "next-intl/server";

import CourseScope from "@/components/minigames/course-scope";
import MatchGame from "@/components/minigames/match-game";
import PageHeader from "@/components/ui/page-header";
import { firstCourseParam } from "@/lib/minigames";
import { getSessionProvider } from "@/lib/session-profile";

export default async function MatchGamePage({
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
    const cards = (await provider.getDueFlashcards(selected?.id)).map((card) => ({
      front: card.front,
      back: card.back,
    }));
    content = <MatchGame key={selected?.id ?? "all"} cards={cards} backHref={backHref} />;
  }

  return (
    <div>
      <PageHeader title={t("matchTitle")} subtitle={t("matchDesc")} />
      <CourseScope
        basePath="/minigames/match"
        scope={requested}
        courses={courses.map((c) => ({ id: c.id, name: c.name }))}
      />
      <div className="mt-4">{content}</div>
    </div>
  );
}
