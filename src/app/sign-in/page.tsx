import { Suspense } from "react";
import { getTranslations } from "next-intl/server";

import LanguageSwitcher from "@/components/shell/language-switcher";
import SignInForm from "@/components/auth/sign-in-form";

export default async function SignInPage() {
  const t = await getTranslations("auth");
  // Mode probe: the Google button renders only when the server config exists
  // (the flow itself double-checks and bounces back generically).
  const googleEnabled = Boolean((process.env.GOOGLE_CLIENT_ID ?? "").trim());

  return (
    <main className="relative flex min-h-screen items-center justify-center px-4 py-10">
      <div className="absolute top-5 right-5">
        <LanguageSwitcher />
      </div>
      <div className="flex w-full max-w-[420px] flex-col gap-4">
        {/* useSearchParams needs the Suspense boundary for the static shell */}
        <Suspense fallback={<div className="card !p-8 min-h-[420px]" />}>
          <SignInForm googleEnabled={googleEnabled} />
        </Suspense>
        <p className="text-muted text-center text-[12.5px] font-semibold">{t("footerHint")}</p>
      </div>
    </main>
  );
}
