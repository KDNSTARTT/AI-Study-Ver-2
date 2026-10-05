import { getTranslations } from "next-intl/server";

import PageHeader from "@/components/ui/page-header";
import AccuracyTrendChart from "@/components/progress/accuracy-trend-chart";
import GamificationBlock from "@/components/progress/gamification-block";
import GapList from "@/components/progress/gap-list";
import HoursChart from "@/components/progress/hours-chart";
import MasteryBars from "@/components/progress/mastery-bars";
import SessionList from "@/components/progress/session-list";
import { getDataProvider } from "@/lib/data-provider";
import { getSessionProfile } from "@/lib/session-profile";

function StatBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-surface border-border rounded-[var(--r-card)] border px-4 py-3.5 shadow-[var(--shadow-card)]">
      <div className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
        {label}
      </div>
      <div className="font-display text-ink mt-1 text-[20px] font-bold">{value}</div>
    </div>
  );
}

export default async function ProgressPage() {
  const [progress, courses, profile, achievements, t] = await Promise.all([
    getDataProvider().getProgress(),
    getDataProvider().getCourses(),
    getSessionProfile(),
    getDataProvider().getAchievements(),
    getTranslations("progress"),
  ]);
  const courseNames = Object.fromEntries(courses.map((c) => [c.id, c.name]));

  const stats: { label: string; value: string }[] = [
    { label: t("statHours"), value: t("statHoursValue", { count: progress.totals.hoursThisWeek }) },
    { label: t("statLessons"), value: String(progress.totals.lessonsCompleted) },
    { label: t("statSessions"), value: String(progress.totals.sessionsThisWeek) },
    {
      label: t("statAccuracy"),
      value: t("statAccuracyValue", { pct: progress.totals.accuracyPct }),
    },
    { label: t("statCards"), value: String(progress.totals.cardsReviewed) },
    { label: t("statQuizzes"), value: String(progress.totals.quizzesTaken) },
  ];

  return (
    <div>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />

      <div className="mb-[18px] grid grid-cols-2 gap-[18px] md:grid-cols-3 xl:grid-cols-6">
        {stats.map((stat) => (
          <StatBox key={stat.label} label={stat.label} value={stat.value} />
        ))}
      </div>

      <div className="grid grid-cols-12 gap-[18px]">
        <GamificationBlock profile={profile} achievements={achievements} className="col-span-12 lg:col-span-7" />
        <HoursChart weeklyHours={progress.weeklyHours} className="col-span-12 lg:col-span-7" />
        <AccuracyTrendChart trend={progress.accuracyTrend} className="col-span-12 lg:col-span-5" />
        <MasteryBars mastery={progress.courseMastery} className="col-span-12 lg:col-span-5" />
        <GapList gaps={progress.gaps} className="col-span-12 lg:col-span-7" />
        <SessionList
          sessions={progress.recentSessions}
          courseNames={courseNames}
          className="col-span-12"
        />
      </div>
    </div>
  );
}
