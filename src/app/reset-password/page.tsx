import { Suspense } from "react";
import { getTranslations } from "next-intl/server";

import ResetPasswordForm from "@/components/auth/reset-password-form";
import LanguageSwitcher from "@/components/shell/language-switcher";

export default async function ResetPasswordPage() {
  const t = await getTranslations("auth");

  return (
    <main className="relative flex min-h-screen items-center justify-center px-4 py-10">
      <div className="absolute top-5 right-5">
        <LanguageSwitcher />
      </div>
      <div className="flex w-full max-w-[420px] flex-col gap-4">
        {/* useSearchParams needs the Suspense boundary for the static shell */}
        <Suspense fallback={<div className="card !p-8 min-h-[320px]" />}>
          <ResetPasswordForm />
        </Suspense>
        <p className="text-muted text-center text-[12.5px] font-semibold">{t("footerHint")}</p>
      </div>
    </main>
  );
}
