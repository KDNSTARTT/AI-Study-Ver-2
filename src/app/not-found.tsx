import { Compass } from "@phosphor-icons/react/dist/ssr";
import { getTranslations } from "next-intl/server";
import Link from "next/link";

export default async function NotFound() {
  const t = await getTranslations("common");

  return (
    <main className="grid min-h-screen place-items-center px-6">
      <div className="card flex max-w-md flex-col items-center gap-3 py-12 text-center">
        <span className="bg-primary-soft text-primary flex size-14 items-center justify-center rounded-full">
          <Compass size={28} aria-hidden />
        </span>
        <h1 className="font-display text-ink text-[20px] font-bold">{t("notFoundTitle")}</h1>
        <p className="text-muted text-[13px] font-semibold">{t("notFoundHint")}</p>
        <Link href="/" className="btn btn-primary mt-1">
          {t("backHome")}
        </Link>
      </div>
    </main>
  );
}
