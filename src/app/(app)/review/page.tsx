import { getTranslations } from "next-intl/server";

import ReviewSuggestionList from "@/components/review/review-suggestion-list";
import PageHeader from "@/components/ui/page-header";
import { getDataProvider } from "@/lib/data-provider";

export default async function ReviewPage() {
  const [suggestions, t] = await Promise.all([
    getDataProvider().getReviewSuggestions(),
    getTranslations("review"),
  ]);

  return (
    <div className="mx-auto max-w-[860px]">
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        count={t("count", { count: suggestions.length })}
      />
      <section className="card mt-4">
        <ReviewSuggestionList suggestions={suggestions} />
      </section>
    </div>
  );
}
