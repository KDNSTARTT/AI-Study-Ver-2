import { Cards } from "@phosphor-icons/react/dist/ssr";
import { getTranslations } from "next-intl/server";

import FlashcardReview from "@/components/flashcards/flashcard-review";
import PageHeader from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/state-blocks";
import { getDataProvider } from "@/lib/data-provider";

// ?course=<id>&topic=<name> — the "practice this topic" deep link from the
// gap panel. A gap topic comes from quiz questions while a flashcard topic
// comes from generation, so the filtered deck can legitimately be empty and
// gets its own grace state instead of the plain "nothing due" one.
export default async function FlashcardsPage({
  searchParams,
}: {
  searchParams: Promise<{ course?: string; topic?: string }>;
}) {
  const { course, topic } = await searchParams;
  const courseFilter = course?.trim() || undefined;
  const topicFilter = topic?.trim();
  const [cards, courses, t] = await Promise.all([
    getDataProvider().getDueFlashcards(courseFilter),
    getDataProvider().getCourses(),
    getTranslations("flashcards"),
  ]);
  const courseNames = Object.fromEntries(courses.map((c) => [c.id, c.name]));
  const filtered = topicFilter
    ? cards.filter((card) => card.topic.trim() === topicFilter)
    : cards;

  return (
    <div>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        count={t("countDue", { count: filtered.length })}
      />
      {filtered.length === 0 ? (
        <section className="card">
          {topicFilter ? (
            <EmptyState
              title={t("filterEmptyTitle")}
              hint={t("filterEmptyHint")}
              icon={<Cards size={26} aria-hidden />}
            />
          ) : (
            <EmptyState
              title={t("empty")}
              hint={t("emptyHint")}
              icon={<Cards size={26} aria-hidden />}
            />
          )}
        </section>
      ) : (
        <FlashcardReview
          key={`${filtered.length}-${filtered[0]?.id ?? ""}`}
          cards={filtered}
          courseNames={courseNames}
        />
      )}
    </div>
  );
}
