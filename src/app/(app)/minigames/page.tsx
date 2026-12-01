import { Lightning, PencilLine, PuzzlePiece } from "@phosphor-icons/react/dist/ssr";
import { getTranslations } from "next-intl/server";
import Link from "next/link";

import PageHeader from "@/components/ui/page-header";
import CourseScope from "@/components/minigames/course-scope";
import { firstCourseParam } from "@/lib/minigames";
import { getSessionProvider } from "@/lib/session-profile";

export default async function MiniGamesPage({
  searchParams,
}: {
  searchParams: Promise<{ course?: string | string[] }>;
}) {
  const { course } = await searchParams;
  const provider = getSessionProvider();
  const [courses, t] = await Promise.all([provider.getCourses(), getTranslations("minigames")]);

  // The list itself has no scope-dependent content; the raw scope stays in
  // the links until the learner picks one of their own courses.
  const requested = firstCourseParam(course);
  const suffix = requested ? `?course=${encodeURIComponent(requested)}` : "";

  return (
    <div>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <CourseScope
        basePath="/minigames"
        scope={requested}
        courses={courses.map((c) => ({ id: c.id, name: c.name }))}
      />

      <div className="mt-4 grid grid-cols-1 gap-[18px] md:grid-cols-3">
        <Link
          href={`/minigames/match${suffix}`}
          className="card hover:border-primary-soft group flex cursor-pointer flex-col gap-2.5 p-5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft"
        >
          <span className="bg-primary-soft text-primary flex size-11 items-center justify-center rounded-full">
            <PuzzlePiece size={22} weight="fill" aria-hidden />
          </span>
          <h2 className="card-title">{t("matchTitle")}</h2>
          <p className="text-muted text-[13px] font-semibold">{t("matchDesc")}</p>
        </Link>

        <Link
          href={`/minigames/gap${suffix}`}
          className="card hover:border-primary-soft group flex cursor-pointer flex-col gap-2.5 p-5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft"
        >
          <span className="bg-amber-soft text-amber flex size-11 items-center justify-center rounded-full">
            <PencilLine size={22} weight="fill" aria-hidden />
          </span>
          <h2 className="card-title">{t("gapTitle")}</h2>
          <p className="text-muted text-[13px] font-semibold">{t("gapDesc")}</p>
        </Link>

        <Link
          href={`/minigames/quick${suffix}`}
          className="card hover:border-primary-soft group flex cursor-pointer flex-col gap-2.5 p-5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft"
        >
          <span className="bg-red-soft text-red flex size-11 items-center justify-center rounded-full">
            <Lightning size={22} weight="fill" aria-hidden />
          </span>
          <h2 className="card-title">{t("quickTitle")}</h2>
          <p className="text-muted text-[13px] font-semibold">{t("quickDesc")}</p>
        </Link>
      </div>
    </div>
  );
}
