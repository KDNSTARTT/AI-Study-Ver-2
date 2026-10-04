import { Lightbulb } from "@phosphor-icons/react/dist/ssr";
import { getTranslations } from "next-intl/server";

import GapPanel from "@/components/review/gap-panel";
import ReviewSuggestionList from "@/components/review/review-suggestion-list";
import PageHeader from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/state-blocks";
import { getDataProvider } from "@/lib/data-provider";
import type { GapSeverity } from "@/lib/types";

const SEVERITY_ORDER: Record<GapSeverity, number> = { high: 0, medium: 1, low: 2 };

export default async function ReviewPage() {
  const provider = getDataProvider();
  const [suggestions, gaps, courses, t] = await Promise.all([
    provider.getReviewSuggestions(),
    provider.getKnowledgeGaps(),
    provider.getCourses(),
    getTranslations("review"),
  ]);
  const courseNames = Object.fromEntries(courses.map((c) => [c.id, c.name]));
  const openGaps = gaps
    .filter((gap) => gap.status === "open")
    .sort(
      (a, b) =>
        SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.accuracyPct - b.accuracyPct,
    );

  return (
    <div className="mx-auto max-w-[860px]">
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        count={t("count", { count: suggestions.length })}
      />
      <div className="mt-4">
        <GapPanel gaps={openGaps} courseNames={courseNames} />
      </div>
      <section className="card mt-4">
        {suggestions.length === 0 ? (
          <EmptyState
            title={t("suggestionsEmpty")}
            hint={t("suggestionsEmptyHint")}
            icon={<Lightbulb size={26} aria-hidden />}
          />
        ) : (
          <ReviewSuggestionList suggestions={suggestions} />
        )}
      </section>
    </div>
  );
}
