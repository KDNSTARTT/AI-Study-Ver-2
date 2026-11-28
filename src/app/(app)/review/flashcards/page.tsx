import { Cards } from "@phosphor-icons/react/dist/ssr";
import { getTranslations } from "next-intl/server";
import Link from "next/link";

import FlashcardReview from "@/components/flashcards/flashcard-review";
import PageHeader from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/state-blocks";
import { getSessionProvider } from "@/lib/session-profile";

// ?course=<id>&topic=<name> — the "practice this topic" deep link from the
// gap panel. A gap topic comes from quiz questions while a flashcard topic
// comes from generation, so the filtered deck can legitimately be empty and
// gets its own grace state instead of the plain "nothing due" one.
export default async function FlashcardsPage({
  searchParams,
}: {
  searchParams: Promise<{ course?: string; topic?: string; lesson?: string }>;
}) {
  const { course, topic, lesson } = await searchParams;
  const courseFilter = course?.trim() || undefined;
  const topicFilter = topic?.trim();
  const lessonFilter = lesson?.trim() || undefined;
  const [cards, courses, t] = await Promise.all([
    getSessionProvider().getDueFlashcards(courseFilter),
    getSessionProvider().getCourses(),
    getTranslations("flashcards"),
  ]);
  const courseNames = Object.fromEntries(courses.map((c) => [c.id, c.name]));
  const filtered = cards.filter((card) =>
    (!topicFilter || card.topic.trim() === topicFilter) && (!lessonFilter || card.lessonId === lessonFilter),
  );
  const emptyState = (
    <section className="card">
      {topicFilter ? (
        <div className="flex flex-col items-center gap-3">
          <EmptyState
            title={t("filterEmptyTitle")}
            hint={t("filterEmptyHint")}
            icon={<Cards size={26} aria-hidden />}
            className="w-full"
          />
          {/* The generate-from-gap buttons live on the Review screen. */}
          <Link href="/review" className="btn btn-secondary">
            {t("filterEmptyCta")}
          </Link>
        </div>
      ) : (
        <EmptyState
          title={t("empty")}
          hint={t("emptyHint")}
          icon={<Cards size={26} aria-hidden />}
        />
      )}
    </section>
  );

  return (
    <div>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        count={t("countDue", { count: filtered.length })}
      />
      <FlashcardReview
        key={JSON.stringify([courseFilter, topicFilter || undefined, lessonFilter])}
        cards={filtered}
        courseNames={courseNames}
        emptyState={emptyState}
      />
    </div>
  );
}
