import { getTranslations } from "next-intl/server";

import LanguageSwitcher from "@/components/shell/language-switcher";
import SignInForm from "@/components/auth/sign-in-form";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const t = await getTranslations("auth");
  const { error } = await searchParams;

  return (
    <main className="relative flex min-h-screen items-center justify-center px-4 py-10">
      <div className="absolute top-5 right-5">
        <LanguageSwitcher />
      </div>
      <div className="flex w-full max-w-[420px] flex-col gap-4">
        <SignInForm oauthError={error === "oauth"} />
        <p className="text-muted text-center text-[12.5px] font-semibold">{t("footerHint")}</p>
      </div>
    </main>
  );
}
