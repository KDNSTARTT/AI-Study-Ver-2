"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, useTransition } from "react";

import { changePasswordAction, requestPasswordChangeAction, resendPasswordChangeOtpAction } from "@/lib/actions/auth";

const LABEL_CLASS = "text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase";
const ERROR_CLASS = "text-red text-[12.5px] font-bold";

export default function ChangePasswordForm() {
  const t = useTranslations("auth");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [requestId, setRequestId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [resent, setResent] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [pendingAction, setPendingAction] = useState<"send" | "resend" | "confirm">("send");
  const [pending, startTransition] = useTransition();
  const otpInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (requestId) otpInput.current?.focus();
  }, [requestId]);

  function requestCode(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setFormError(null);
    setSuccess(false);
    if (newPassword.length < 6) {
      setFieldError(t("errPasswordShort"));
      return;
    }
    setFieldError(null);
    setPendingAction("send");

    startTransition(async () => {
      const result = await requestPasswordChangeAction(currentPassword, newPassword);
      if (!result.ok) {
        setFormError(t(result.error));
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setRequestId(result.requestId);
    });
  }

  function confirm(event: React.FormEvent) {
    event.preventDefault();
    if (!requestId || pending) return;
    setFormError(null);
    if (!/^\d{6}$/.test(code.trim())) {
      setFieldError(t("errOtpRequired"));
      return;
    }
    setFieldError(null);
    setPendingAction("confirm");

    startTransition(async () => {
      const result = await changePasswordAction(requestId, code.trim());
      if (!result.ok) {
        setFormError(t(result.error ?? "generic"));
        return;
      }
      resetCodeStep();
      setSuccess(true);
    });
  }

  function resend() {
    if (!requestId || pending) return;
    setFormError(null);
    setFieldError(null);
    setResent(false);
    setPendingAction("resend");

    startTransition(async () => {
      const result = await resendPasswordChangeOtpAction(requestId);
      if (!result.ok) {
        setFormError(t(result.error ?? "generic"));
        return;
      }
      setCode("");
      setResent(true);
    });
  }

  function resetCodeStep() {
    setRequestId(null);
    setCode("");
    setResent(false);
    setFieldError(null);
    setFormError(null);
  }

  return (
    <section className="card !p-6 flex flex-col gap-4">
      <h2 className="font-display text-ink text-[16px] font-bold">{t("accountPasswordTitle")}</h2>

      {formError && (
        <p role="alert" className={`bg-red-soft rounded-xl px-3.5 py-2.5 ${ERROR_CLASS}`}>
          {formError}
        </p>
      )}
      {success && (
        <p role="status" className="bg-primary-soft text-primary rounded-xl px-3.5 py-2.5 text-[12.5px] font-bold">
          {t("changePasswordSuccess")}
        </p>
      )}

      {requestId ? (
        <form key="otp" onSubmit={confirm} noValidate className="flex flex-col gap-3.5">
          <p role="status" className="text-muted text-[13px] font-semibold">
            {resent ? t("resendSent") : t("changePasswordCodeSent")}
          </p>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="account-password-otp" className={LABEL_CLASS}>
              {t("fieldOtp")}
            </label>
            <input
              ref={otpInput}
              id="account-password-otp"
              className="input"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder={t("fieldOtpPlaceholder")}
              value={code}
              aria-invalid={!!fieldError}
              aria-describedby={fieldError ? "account-password-otp-error" : undefined}
              onChange={(e) => setCode(e.target.value)}
            />
            {fieldError && (
              <p id="account-password-otp-error" className={ERROR_CLASS}>
                {fieldError}
              </p>
            )}
          </div>
          <div className="mt-1 flex flex-wrap gap-2">
            <button type="submit" className="btn btn-primary" disabled={pending}>
              {pending && pendingAction === "confirm" ? t("changePasswordConfirming") : t("changePasswordSubmit")}
            </button>
            <button type="button" className="btn btn-secondary" onClick={resend} disabled={pending}>
              {pending && pendingAction === "resend" ? t("changePasswordResending") : t("resendOtp")}
            </button>
            <button type="button" className="btn btn-ghost" onClick={resetCodeStep} disabled={pending}>
              {t("changePasswordReenter")}
            </button>
          </div>
        </form>
      ) : (
        <form key="passwords" onSubmit={requestCode} noValidate className="flex flex-col gap-3.5">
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
            {pending && pendingAction === "send" ? t("changePasswordSending") : t("changePasswordSendCode")}
          </button>
        </form>
      )}
    </section>
  );
}
