"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { resetPasswordAction } from "@/lib/actions/auth";

const LABEL_CLASS = "text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase";
const ERROR_CLASS = "text-red text-[12.5px] font-bold";

export default function ResetPasswordForm() {
  const t = useTranslations("auth");
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";

  const [password, setPassword] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (password.length < 6) {
      setFieldError(t("errPasswordShort"));
      return;
    }
    setFieldError(null);
    setFormError(null);

    startTransition(async () => {
      const result = await resetPasswordAction(token, password);
      if (!result.ok) {
        setFormError(t(result.error ?? "generic"));
        return;
      }
      // The reset signs the user in fresh (all old sessions are revoked).
      router.replace("/");
      router.refresh();
    });
  }

  return (
    <section className="card !p-8 flex flex-col gap-5">
      <div className="flex flex-col gap-0.5 text-center">
        <h1 className="font-display text-ink text-[22px] leading-tight font-bold">
          {t("resetTitle")}
        </h1>
        <p className="text-muted text-[13px] font-semibold">{t("resetSubtitle")}</p>
      </div>

      {formError && (
        <p role="alert" className={`bg-red-soft rounded-[10px] px-3.5 py-2.5 ${ERROR_CLASS}`}>
          {formError}
        </p>
      )}

      <form onSubmit={submit} noValidate className="flex flex-col gap-3.5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="reset-password" className={LABEL_CLASS}>
            {t("fieldNewPassword")}
          </label>
          <input
            id="reset-password"
            className="input"
            type="password"
            autoComplete="new-password"
            value={password}
            aria-invalid={!!fieldError}
            aria-describedby={fieldError ? "reset-password-error" : undefined}
            onChange={(e) => setPassword(e.target.value)}
          />
          {fieldError && (
            <p id="reset-password-error" className={ERROR_CLASS}>
              {fieldError}
            </p>
          )}
        </div>

        <button type="submit" className="btn btn-primary mt-1 w-full" disabled={pending}>
          {pending ? t("resetSubmitting") : t("resetSubmit")}
        </button>
      </form>
    </section>
  );
}
