import { ArrowLeft } from "@phosphor-icons/react/dist/ssr";
import { getTranslations } from "next-intl/server";
import Link from "next/link";

import PlanWeekGrid from "@/components/plan/plan-week-grid";
import PageHeader from "@/components/ui/page-header";
import { getSessionProvider } from "@/lib/session-profile";

export default async function PlanPage() {
  const provider = getSessionProvider();
  const [entries, courses, targets, t, tCommon] = await Promise.all([
    provider.getStudyPlan(),
    provider.getCourses(),
    provider.getStudyPlanTargets(),
    getTranslations("plan"),
    getTranslations("common"),
  ]);

  return (
    <div data-study-plan>
      <Link href="/" className="text-muted hover:text-primary mb-3 inline-flex items-center gap-1 text-[13px] font-bold md:hidden">
        <ArrowLeft size={15} aria-hidden />
        {tCommon("backHome")}
      </Link>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <section className="card mt-4 py-5">
        <PlanWeekGrid entries={entries} courses={courses} targets={targets} />
      </section>
    </div>
  );
}
