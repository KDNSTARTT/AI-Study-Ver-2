import { getLocale, getTranslations } from "next-intl/server";
import { Flame, Lightning } from "@phosphor-icons/react/dist/ssr";

import type { Profile } from "@/lib/types";

import LanguageSwitcher from "./language-switcher";
import SignOutButton from "@/components/auth/sign-out-button";

function greetingKey(hour: number): "greetingMorning" | "greetingAfternoon" | "greetingEvening" {
  if (hour < 12) return "greetingMorning";
  if (hour < 18) return "greetingAfternoon";
  return "greetingEvening";
}

export default async function Topbar({ profile }: { profile: Profile }) {
  const t = await getTranslations("topbar");
  const locale = await getLocale();
  const xp = new Intl.NumberFormat(locale).format(profile.xp);

  return (
    <header className="flex flex-wrap items-center justify-between gap-3 px-8 pb-2 pt-6">
      <h1 className="font-display text-ink text-[27px] leading-tight font-bold">
        {t(greetingKey(new Date().getHours()))}, {profile.displayName}
      </h1>
      <div className="flex items-center gap-2.5">
        <span className="bg-red-soft text-red flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-bold">
          <Flame size={15} weight="fill" aria-hidden />
          {t("streakDays", { count: profile.streakCurrent })}
        </span>
        <span className="bg-amber-soft text-amber flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-bold">
          <Lightning size={15} weight="fill" aria-hidden />
          {t("xp", { count: xp })}
        </span>
        <LanguageSwitcher />
        <SignOutButton />
      </div>
    </header>
  );
}
