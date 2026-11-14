import { getTranslations } from "next-intl/server";

import ForgotPasswordForm from "@/components/auth/forgot-password-form";
import LanguageSwitcher from "@/components/shell/language-switcher";

export default async function ForgotPasswordPage() {
  const t = await getTranslations("auth");

  return (
    <main className="relative flex min-h-screen items-center justify-center px-4 py-10">
      <div className="absolute top-5 right-5">
        <LanguageSwitcher />
      </div>
      <div className="flex w-full max-w-[420px] flex-col gap-4">
        <ForgotPasswordForm />
        <p className="text-muted text-center text-[12.5px] font-semibold">{t("footerHint")}</p>
      </div>
    </main>
  );
}
