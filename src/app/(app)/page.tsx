import { getTranslations } from "next-intl/server";

import { getDataProvider } from "@/lib/data-provider";
import { greetingKeyForHour } from "@/lib/greeting";
import { getSessionProfile } from "@/lib/session-profile";

import AddCourseForm from "@/components/dashboard/add-course-form";
import DeadlineList from "@/components/dashboard/deadline-list";
import ProgressRing from "@/components/dashboard/progress-ring";
import StreakCard from "@/components/dashboard/streak-card";
import StudyChart from "@/components/dashboard/study-chart";
import TodayFocus from "@/components/dashboard/today-focus";

export default async function DashboardPage() {
  const [data, profile, t] = await Promise.all([
    getDataProvider().getDashboard(),
    getSessionProfile(),
    getTranslations("dashboard"),
  ]);

  return (
    <div className="grid grid-cols-12 gap-[18px]">
      <h1 className="font-display text-ink col-span-12 text-[27px] leading-tight font-bold">
        {t(greetingKeyForHour(new Date().getHours()))}, {profile.displayName}
      </h1>
      <TodayFocus focus={data.todayFocus} className="col-span-12 xl:col-span-9 xl:row-span-2" />
      <ProgressRing completion={data.completion} className="col-span-12 md:col-span-6 xl:col-span-3" />
      <DeadlineList deadlines={data.deadlines} className="col-span-12 md:col-span-6 xl:col-span-3" />
      <AddCourseForm className="col-span-12 md:col-span-6 xl:col-span-6" />
      <StudyChart weeklyHours={data.weeklyHours} className="col-span-12 md:col-span-6 xl:col-span-3" />
      <StreakCard
        streak={data.streak}
        weeklyHours={data.weeklyHours}
        className="col-span-12 md:col-span-6 xl:col-span-3"
      />
    </div>
  );
}
