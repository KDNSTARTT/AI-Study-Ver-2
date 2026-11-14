import { getLocale, getTranslations } from "next-intl/server";
import Link from "next/link";
import { Flame, Lightning, UserCircle } from "@phosphor-icons/react/dist/ssr";

import type { Profile } from "@/lib/types";

import LanguageSwitcher from "./language-switcher";
import SignOutButton from "@/components/auth/sign-out-button";

export default async function Topbar({ profile }: { profile: Profile }) {
  const t = await getTranslations("topbar");
  const tAuth = await getTranslations("auth");
  const locale = await getLocale();
  const xp = new Intl.NumberFormat(locale).format(profile.xp);

  return (
    <header className="flex flex-wrap items-center justify-end gap-3 px-8 pb-2 pt-6">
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
        <Link
          href="/account"
          aria-label={tAuth("accountTitle")}
          title={tAuth("accountTitle")}
          className="text-muted hover:text-ink focus-visible:ring-primary-soft flex size-9 cursor-pointer items-center justify-center rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px]"
        >
          <UserCircle size={20} weight="light" aria-hidden />
        </Link>
        <SignOutButton />
      </div>
    </header>
  );
}
