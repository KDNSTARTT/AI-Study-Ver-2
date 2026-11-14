"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { changePasswordAction } from "@/lib/actions/auth";

const LABEL_CLASS = "text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase";
const ERROR_CLASS = "text-red text-[12.5px] font-bold";

export default function ChangePasswordForm() {
  const t = useTranslations("auth");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (newPassword.length < 6) {
      setFieldError(t("errPasswordShort"));
      return;
    }
    setFieldError(null);
    setFormError(null);
    setSuccess(false);

    startTransition(async () => {
      const result = await changePasswordAction(currentPassword, newPassword);
      if (!result.ok) {
        setFormError(t(result.error ?? "generic"));
        return;
      }
      setSuccess(true);
      setCurrentPassword("");
      setNewPassword("");
    });
  }

  return (
    <section className="card !p-6 flex flex-col gap-4">
      <h2 className="font-display text-ink text-[16px] font-bold">{t("accountPasswordTitle")}</h2>

      {formError && (
        <p role="alert" className={`bg-red-soft rounded-[10px] px-3.5 py-2.5 ${ERROR_CLASS}`}>
          {formError}
        </p>
      )}
      {success && (
        <p className="bg-primary-soft text-primary rounded-[10px] px-3.5 py-2.5 text-[12.5px] font-bold">
          {t("changePasswordSuccess")}
        </p>
      )}

      <form onSubmit={submit} noValidate className="flex flex-col gap-3.5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="account-current-password" className={LABEL_CLASS}>
            {t("fieldCurrentPassword")}
          </label>
          <input
            id="account-current-password"
            className="input"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="account-new-password" className={LABEL_CLASS}>
            {t("fieldNewPassword")}
          </label>
          <input
            id="account-new-password"
            className="input"
            type="password"
            autoComplete="new-password"
            value={newPassword}
            aria-invalid={!!fieldError}
            aria-describedby={fieldError ? "account-new-password-error" : undefined}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          {fieldError && (
            <p id="account-new-password-error" className={ERROR_CLASS}>
              {fieldError}
            </p>
          )}
        </div>

        <button type="submit" className="btn btn-primary mt-1 self-start" disabled={pending}>
          {pending ? t("changePasswordSubmitting") : t("changePasswordSubmit")}
        </button>
      </form>
    </section>
  );
}
