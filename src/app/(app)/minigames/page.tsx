import { Lightning, PencilLine, PuzzlePiece } from "@phosphor-icons/react/dist/ssr";
import { getTranslations } from "next-intl/server";
import Link from "next/link";

import PageHeader from "@/components/ui/page-header";

export default async function MiniGamesPage() {
  const t = await getTranslations("minigames");

  return (
    <div>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />

      <div className="grid grid-cols-1 gap-[18px] md:grid-cols-3">
        <Link
          href="/minigames/match"
          className="card hover:border-primary-soft group flex cursor-pointer flex-col gap-2.5 p-5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft"
        >
          <span className="bg-primary-soft text-primary flex size-11 items-center justify-center rounded-full">
            <PuzzlePiece size={22} weight="fill" aria-hidden />
          </span>
          <h2 className="card-title">{t("matchTitle")}</h2>
          <p className="text-muted text-[13px] font-semibold">{t("matchDesc")}</p>
        </Link>

        <Link
          href="/minigames/gap"
          className="card hover:border-primary-soft group flex cursor-pointer flex-col gap-2.5 p-5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft"
        >
          <span className="bg-amber-soft text-amber flex size-11 items-center justify-center rounded-full">
            <PencilLine size={22} weight="fill" aria-hidden />
          </span>
          <h2 className="card-title">{t("gapTitle")}</h2>
          <p className="text-muted text-[13px] font-semibold">{t("gapDesc")}</p>
        </Link>

        <Link
          href="/minigames/quick"
          className="card hover:border-primary-soft group flex cursor-pointer flex-col gap-2.5 p-5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft"
        >
          <span className="bg-red-soft text-red flex size-11 items-center justify-center rounded-full">
            <Lightning size={22} weight="fill" aria-hidden />
          </span>
          <h2 className="card-title">{t("quickTitle")}</h2>
          <p className="text-muted text-[13px] font-semibold">{t("quickDesc")}</p>
        </Link>
      </div>
    </div>
  );
}
