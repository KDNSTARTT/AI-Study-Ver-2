"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { resendOtpAction, verifyOtpAction } from "@/lib/actions/auth";

const LABEL_CLASS = "text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase";
const ERROR_CLASS = "text-red text-[12.5px] font-bold";
const OTP_RE = /^\d{6}$/;

export default function VerifyEmailForm() {
  const t = useTranslations("auth");
  const router = useRouter();
  const searchParams = useSearchParams();
  const email = searchParams.get("email") ?? "";

  const [code, setCode] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const [pending, startTransition] = useTransition();
  const [resendPending, startResendTransition] = useTransition();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (!OTP_RE.test(code.trim())) {
      setFieldError(t("errOtpRequired"));
      return;
    }
    setFieldError(null);
    setFormError(null);

    startTransition(async () => {
      const result = await verifyOtpAction(email, code.trim());
      if (!result.ok) {
        setFormError(t(result.error ?? "generic"));
        return;
      }
      router.replace("/");
      router.refresh();
    });
  }

  function resend() {
    if (resendPending) return;
    setResent(false);
    setFormError(null);

    startResendTransition(async () => {
      const result = await resendOtpAction(email);
      if (!result.ok) {
        setFormError(t(result.error ?? "generic"));
        return;
      }
      setResent(true);
    });
  }

  return (
    <section className="card !p-8 flex flex-col gap-5">
      <div className="flex flex-col gap-0.5 text-center">
        <h1 className="font-display text-ink text-[22px] leading-tight font-bold">
          {t("verifyTitle")}
        </h1>
        <p className="text-muted text-[13px] font-semibold">
          {t("verifySubtitle", { email })}
        </p>
      </div>

      {formError && (
        <p role="alert" className={`bg-red-soft rounded-[10px] px-3.5 py-2.5 ${ERROR_CLASS}`}>
          {formError}
        </p>
      )}
      {resent && (
        <p className="bg-primary-soft text-primary rounded-[10px] px-3.5 py-2.5 text-[12.5px] font-bold">
          {t("resendSent")}
        </p>
      )}

      <form onSubmit={submit} noValidate className="flex flex-col gap-3.5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="verify-otp" className={LABEL_CLASS}>
            {t("fieldOtp")}
          </label>
          <input
            id="verify-otp"
            className="input text-center font-bold tracking-[8px]"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder={t("fieldOtpPlaceholder")}
            value={code}
            aria-invalid={!!fieldError}
            aria-describedby={fieldError ? "verify-otp-error" : undefined}
            onChange={(e) => setCode(e.target.value)}
          />
          {fieldError && (
            <p id="verify-otp-error" className={ERROR_CLASS}>
              {fieldError}
            </p>
          )}
        </div>

        <button type="submit" className="btn btn-primary mt-1 w-full" disabled={pending}>
          {pending ? t("verifySubmitting") : t("verifySubmit")}
        </button>
      </form>

      <p className="text-ink-2 text-center text-[13px] font-semibold">
        {t("verifyResendHint")}{" "}
        <button
          type="button"
          onClick={resend}
          disabled={resendPending}
          className="text-primary hover:text-primary-hover focus-visible:ring-primary-soft cursor-pointer rounded font-extrabold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] disabled:opacity-60"
        >
          {t("resendOtp")}
        </button>
      </p>
    </section>
  );
}
