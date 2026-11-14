import { getTranslations } from "next-intl/server";

import PlanWeekGrid from "@/components/plan/plan-week-grid";
import PageHeader from "@/components/ui/page-header";
import { getSessionProvider } from "@/lib/session-profile";

export default async function PlanPage() {
  const [entries, t] = await Promise.all([
    getSessionProvider().getStudyPlan(),
    getTranslations("plan"),
  ]);

  return (
    <div>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <section className="card mt-4 py-5">
        <PlanWeekGrid entries={entries} />
      </section>
    </div>
  );
}
