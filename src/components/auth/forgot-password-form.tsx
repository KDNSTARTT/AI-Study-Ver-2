"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { requestPasswordResetAction } from "@/lib/actions/auth";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LABEL_CLASS = "text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase";
const ERROR_CLASS = "text-red text-[12.5px] font-bold";

export default function ForgotPasswordForm() {
  const t = useTranslations("auth");
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (!email.trim()) {
      setEmailError(t("errEmailRequired"));
      return;
    }
    if (!EMAIL_RE.test(email.trim())) {
      setEmailError(t("errEmailInvalid"));
      return;
    }
    setEmailError(null);
    setFormError(null);

    startTransition(async () => {
      const result = await requestPasswordResetAction(email);
      // Anti-enumeration: ok whether or not the account exists; only rate
      // limits and send failures surface.
      if (!result.ok) {
        setFormError(t(result.error ?? "generic"));
        return;
      }
      setSent(true);
    });
  }

  if (sent) {
    return (
      <section className="card !p-8 flex flex-col gap-4 text-center">
        <p className="bg-primary-soft text-primary rounded-[10px] px-3.5 py-2.5 text-[13px] font-bold">
          {t("forgotSuccess")}
        </p>
        <Link
          href="/sign-in"
          className="btn btn-primary w-full"
        >
          {t("backToSignIn")}
        </Link>
      </section>
    );
  }

  return (
    <section className="card !p-8 flex flex-col gap-5">
      <div className="flex flex-col gap-0.5 text-center">
        <h1 className="font-display text-ink text-[22px] leading-tight font-bold">
          {t("forgotTitle")}
        </h1>
        <p className="text-muted text-[13px] font-semibold">{t("forgotSubtitle")}</p>
      </div>

      {formError && (
        <p role="alert" className={`bg-red-soft rounded-[10px] px-3.5 py-2.5 ${ERROR_CLASS}`}>
          {formError}
        </p>
      )}

      <form onSubmit={submit} noValidate className="flex flex-col gap-3.5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="forgot-email" className={LABEL_CLASS}>
            {t("fieldEmail")}
          </label>
          <input
            id="forgot-email"
            className="input"
            type="email"
            autoComplete="email"
            inputMode="email"
            placeholder={t("fieldEmailPlaceholder")}
            value={email}
            aria-invalid={!!emailError}
            aria-describedby={emailError ? "forgot-email-error" : undefined}
            onChange={(e) => setEmail(e.target.value)}
          />
          {emailError && (
            <p id="forgot-email-error" className={ERROR_CLASS}>
              {emailError}
            </p>
          )}
        </div>

        <button type="submit" className="btn btn-primary mt-1 w-full" disabled={pending}>
          {pending ? t("forgotSubmitting") : t("forgotSubmit")}
        </button>
      </form>

      <p className="text-ink-2 text-center text-[13px] font-semibold">
        <Link
          href="/sign-in"
          className="text-primary hover:text-primary-hover focus-visible:ring-primary-soft rounded font-extrabold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px]"
        >
          {t("backToSignIn")}
        </Link>
      </p>
    </section>
  );
}
