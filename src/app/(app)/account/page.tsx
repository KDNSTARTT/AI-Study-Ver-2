import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { displayNameFromAuthUser, NotSignedInError } from "@/lib/data-provider";
import { getAuthUserRow } from "@/lib/auth/current-user";
import { hasUsablePassword } from "@/lib/auth/password";
import ChangePasswordForm from "@/components/auth/change-password-form";

export default async function AccountPage() {
  const t = await getTranslations("auth");

  let email: string;
  let displayName: string;
  let usablePassword: boolean;
  try {
    const user = await getAuthUserRow();
    email = user.email;
    displayName = displayNameFromAuthUser({ full_name: user.full_name }, user.email);
    usablePassword = hasUsablePassword(user.password_hash);
  } catch (error) {
    if (error instanceof NotSignedInError) redirect("/sign-in");
    throw error;
  }

  return (
    <main className="mx-auto w-full max-w-[720px] px-8 pb-10">
      <h1 className="font-display text-ink text-[22px] font-bold">{t("accountTitle")}</h1>

      <section className="card !p-6 mt-4 flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <p className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
            {t("accountDisplayName")}
          </p>
          <p className="text-ink text-[14px] font-bold">{displayName}</p>
        </div>
        <div className="flex flex-col gap-0.5">
          <p className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
            {t("accountEmail")}
          </p>
          <p className="text-ink text-[14px] font-bold">{email}</p>
        </div>
      </section>

      {usablePassword ? (
        <div className="mt-4">
          <ChangePasswordForm />
        </div>
      ) : (
        <p className="card !p-6 mt-4 text-muted text-[13px] font-semibold">
          {t("accountGoogleHint")}
        </p>
      )}
    </main>
  );
}
