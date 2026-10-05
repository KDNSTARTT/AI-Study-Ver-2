import {
  Clock,
  Exam,
  Flame,
  Lightning,
  Sparkle,
  Target,
} from "@phosphor-icons/react/dist/ssr";
import { getLocale, getTranslations } from "next-intl/server";

import SectionCard from "@/components/ui/section-card";
import { levelProgress } from "@/lib/gamification";
import type { Achievement, AchievementId } from "@/lib/gamification";
import type { Profile } from "@/lib/types";

const ACHIEVEMENT_ICON: Record<AchievementId, typeof Sparkle> = {
  "first-session": Sparkle,
  "first-quiz": Exam,
  "quiz-10": Target,
  "streak-3": Flame,
  "streak-7": Flame,
  "level-2": Lightning,
  "hours-10": Clock,
};

const ACHIEVEMENT_KEY: Record<AchievementId, { name: string; description: string }> = {
  "first-session": { name: "achFirstSession", description: "achFirstSessionDesc" },
  "first-quiz": { name: "achFirstQuiz", description: "achFirstQuizDesc" },
  "quiz-10": { name: "achQuiz10", description: "achQuiz10Desc" },
  "streak-3": { name: "achStreak3", description: "achStreak3Desc" },
  "streak-7": { name: "achStreak7", description: "achStreak7Desc" },
  "level-2": { name: "achLevel2", description: "achLevel2Desc" },
  "hours-10": { name: "achHours10", description: "achHours10Desc" },
};

/**
 * The gamification block (spec §17): total XP with the level and progress to
 * the next one, the current/longest streak, and the derived achievements
 * grid. Badges, not confetti.
 */
export default async function GamificationBlock({
  profile,
  achievements,
  className,
}: {
  profile: Profile;
  achievements: Achievement[];
  className?: string;
}) {
  const t = await getTranslations("progress");
  const locale = await getLocale();
  const formatXp = new Intl.NumberFormat(locale);
  const formatDate = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });

  const level = levelProgress(profile.xp);

  return (
    <SectionCard title={t("gamifyTitle")} className={className}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-muted text-[11px] font-extrabold uppercase tracking-[0.5px]">
              {t("xpTotalLabel")}
            </div>
            <div className="mt-0.5 flex items-center gap-2">
              <span className="font-display text-ink text-[24px] font-bold">
                {formatXp.format(profile.xp)}
              </span>
              <span className="bg-amber-soft text-amber rounded-full px-2.5 py-0.5 text-[12px] font-extrabold">
                {t("levelLabel", { level: level.level })}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="bg-red-soft text-red flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-bold">
              <Flame size={15} weight="fill" aria-hidden />
              {t("streakCurrent", { count: profile.streakCurrent })}
            </span>
            <span className="text-muted text-[11.5px] font-bold">
              {t("streakLongest", { count: profile.streakLongest })}
            </span>
          </div>
        </div>

        <div>
          <div className="bg-surface-2 h-2 overflow-hidden rounded-full">
            <div className="h-full rounded-full bg-amber" style={{ width: `${level.pct}%` }} />
          </div>
          <div className="text-muted mt-1.5 text-[11.5px] font-semibold">
            {t("xpToNext", {
              count: level.xpForNextLevel - level.xpIntoLevel,
              next: level.level + 1,
            })}
          </div>
        </div>

        <div>
          <div className="text-muted mb-2 text-[11px] font-extrabold uppercase tracking-[0.5px]">
            {t("achievementsTitle")}
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
            {achievements.map((achievement) => {
              const Icon = ACHIEVEMENT_ICON[achievement.id];
              const key = ACHIEVEMENT_KEY[achievement.id];
              const unlockedAt = achievement.unlockedAt;
              const unlocked = unlockedAt !== null;
              return (
                <div
                  key={achievement.id}
                  title={t(key.description)}
                  className={`flex flex-col gap-1.5 rounded-[var(--r-card)] border px-3 py-2.5 ${
                    unlocked ? "border-transparent bg-amber-soft" : "border-border bg-surface-2"
                  }`}
                >
                  <span className={unlocked ? "text-amber" : "text-muted"}>
                    <Icon size={18} weight={unlocked ? "fill" : "regular"} aria-hidden />
                  </span>
                  <span
                    className={`text-[12.5px] font-extrabold ${unlocked ? "text-ink" : "text-muted"}`}
                  >
                    {t(key.name)}
                  </span>
                  <span
                    className={`text-[11px] font-semibold ${unlocked ? "text-ink-2" : "text-muted"}`}
                  >
                    {unlocked
                      ? t("unlockedOn", { date: formatDate.format(new Date(unlockedAt)) })
                      : t(key.description)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </SectionCard>
  );
}
