import { redirect } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";

import { displayNameFromAuthUser, NotSignedInError } from "@/lib/data-provider";
import { getAuthUserRow } from "@/lib/auth/current-user";
import { hasUsablePassword } from "@/lib/auth/password";
import ChangePasswordForm from "@/components/auth/change-password-form";
import { getSessionProfile, getSessionProvider } from "@/lib/session-profile";
import { levelFromXp } from "@/lib/gamification";
import { MAX_PRIVATE_STORAGE_BYTES } from "@/lib/constants";

export default async function AccountPage() {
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

  const [profile, usage, wallet, t, format] = await Promise.all([
    getSessionProfile(),
    getSessionProvider().getPrivateStorageUsage(),
    getSessionProvider().getDownloadWallet(),
    getTranslations("auth"),
    getFormatter(),
  ]);
  const mb = (bytes: number) => format.number(bytes / (1024 * 1024), { maximumFractionDigits: 1 });
  const fields = [
    [t("accountDisplayName"), displayName],
    [t("accountEmail"), email],
    [t("accountLevel"), format.number(levelFromXp(profile.xp))],
    [t("accountPrivateStorage"), usage.pendingReconciliation
      ? t("accountStorageReconciling")
      : t("accountStorageUsage", { used: mb(usage.bytes), limit: mb(MAX_PRIVATE_STORAGE_BYTES) })],
    [t("accountDownloads"), format.number(wallet.balance)],
  ];
  return (
    <div className="pb-10">
      <h1 className="font-display text-ink text-[22px] leading-tight font-bold">{t("accountTitle")}</h1>

      <dl className="card mt-4 flex max-w-[720px] flex-col gap-3 !p-6">
        {fields.map(([label, value]) => (
          <div key={label} className="flex flex-col gap-0.5">
            <dt className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">{label}</dt>
            <dd className="text-ink text-[14px] font-bold">{value}</dd>
          </div>
        ))}
      </dl>

      {usablePassword ? (
        <div className="mt-4 max-w-[720px]">
          <ChangePasswordForm />
        </div>
      ) : (
        <p className="card text-muted mt-4 max-w-[720px] text-[13px] font-semibold !p-6">
          {t("accountGoogleHint")}
        </p>
      )}
    </div>
  );
}
