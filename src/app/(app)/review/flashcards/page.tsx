import { Cards } from "@phosphor-icons/react/dist/ssr";
import { getTranslations } from "next-intl/server";

import FlashcardReview from "@/components/flashcards/flashcard-review";
import PageHeader from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/state-blocks";
import { getDataProvider } from "@/lib/data-provider";

export default async function FlashcardsPage() {
  const [cards, courses, t] = await Promise.all([
    getDataProvider().getDueFlashcards(),
    getDataProvider().getCourses(),
    getTranslations("flashcards"),
  ]);
  const courseNames = Object.fromEntries(courses.map((c) => [c.id, c.name]));

  return (
    <div>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        count={t("countDue", { count: cards.length })}
      />
      {cards.length === 0 ? (
        <section className="card">
          <EmptyState
            title={t("empty")}
            hint={t("emptyHint")}
            icon={<Cards size={26} aria-hidden />}
          />
        </section>
      ) : (
        <FlashcardReview
          key={`${cards.length}-${cards[0]?.id ?? ""}`}
          cards={cards}
          courseNames={courseNames}
        />
      )}
    </div>
  );
}
