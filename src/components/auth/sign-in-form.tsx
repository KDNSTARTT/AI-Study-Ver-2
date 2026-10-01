"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import {
  EnvelopeSimple,
  Eye,
  EyeSlash,
  GraduationCap,
  GoogleLogo,
} from "@phosphor-icons/react/dist/ssr";

import {
  signInAction,
  signInWithGoogleAction,
  signUpAction,
  type AuthError,
} from "@/lib/actions/auth";

type Mode = "signin" | "signup";
type FieldErrors = { name?: string; email?: string; password?: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LABEL_CLASS = "text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase";
const ERROR_CLASS = "text-red text-[12.5px] font-bold";

export default function SignInForm({ oauthError }: { oauthError: boolean }) {
  const t = useTranslations("auth");
  const router = useRouter();

  const [mode, setMode] = useState<Mode>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(oauthError ? t("errOauth") : null);
  const [confirmEmail, setConfirmEmail] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function validate(): FieldErrors {
    const errors: FieldErrors = {};
    if (mode === "signup" && !name.trim()) errors.name = t("errNameRequired");
    if (!email.trim()) errors.email = t("errEmailRequired");
    else if (!EMAIL_RE.test(email.trim())) errors.email = t("errEmailInvalid");
    if (!password) errors.password = t("errPasswordRequired");
    else if (mode === "signup" && password.length < 6) errors.password = t("errPasswordShort");
    return errors;
  }

  function blurField(field: keyof FieldErrors) {
    // validate on blur, per the auth-form UX guidelines
    const errors = validate();
    setFieldErrors((prev) => ({ ...prev, [field]: errors[field] }));
  }

  function switchMode(next: Mode) {
    setMode(next);
    setFieldErrors({});
    setFormError(null);
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    const errors = validate();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0 || formError) {
      if (Object.keys(errors).length === 0) setFormError(null);
      return;
    }
    setFormError(null);

    startTransition(async () => {
      if (mode === "signup") {
        const result = await signUpAction({ email, password, fullName: name });
        if (!result.ok) {
          setFormError(t(result.error ?? "generic"));
          return;
        }
        if (result.needsEmailConfirm) {
          setConfirmEmail(email.trim());
          return;
        }
      } else {
        const result: { ok: boolean; error?: AuthError } = await signInAction(email, password);
        if (!result.ok) {
          setFormError(t(result.error ?? "generic"));
          return;
        }
      }
      router.replace("/");
      router.refresh();
    });
  }

  function google() {
    if (pending) return;
    setFormError(null);
    startTransition(async () => {
      const result = await signInWithGoogleAction();
      if (result.ok && result.url) {
        window.location.href = result.url;
        return;
      }
      setFormError(t("errOauth"));
    });
  }

  if (confirmEmail) {
    return (
      <section className="card !p-8 flex flex-col items-center gap-4 text-center">
        <span className="bg-green-soft text-green flex size-14 items-center justify-center rounded-full">
          <EnvelopeSimple size={26} weight="fill" aria-hidden />
        </span>
        <div className="flex flex-col gap-1">
          <h2 className="card-title text-[19px]">{t("checkEmailTitle")}</h2>
          <p className="text-ink-2 text-[13.5px] font-semibold">
            {t("checkEmailBody", { email: confirmEmail })}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => {
            setConfirmEmail(null);
            setMode("signin");
          }}
        >
          {t("toSignIn")}
        </button>
      </section>
    );
  }

  const isSignUp = mode === "signup";

  return (
    <section className="card !p-8 flex flex-col gap-5">
      <div className="flex flex-col items-center gap-3 text-center">
        <span className="bg-primary-soft text-primary flex size-13 items-center justify-center rounded-[16px] shadow-[inset_0_-3px_0_rgba(140,50,3,0.14),inset_0_2px_0_rgba(255,255,255,0.6)]">
          <GraduationCap size={28} weight="fill" aria-hidden />
        </span>
        <div className="flex flex-col gap-0.5">
          <h1 className="font-display text-ink text-[22px] leading-tight font-bold">
            {t("welcomeTitle")}
          </h1>
          <p className="text-muted text-[13px] font-semibold">{t("welcomeSubtitle")}</p>
        </div>
      </div>

      {formError && (
        <p role="alert" className={`bg-red-soft rounded-[10px] px-3.5 py-2.5 ${ERROR_CLASS}`}>
          {formError}
        </p>
      )}

      <form onSubmit={submit} noValidate className="flex flex-col gap-3.5">
        {isSignUp && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="auth-name" className={LABEL_CLASS}>
              {t("fieldName")}
            </label>
            <input
              id="auth-name"
              className="input"
              autoComplete="name"
              maxLength={60}
              placeholder={t("fieldNamePlaceholder")}
              value={name}
              aria-invalid={!!fieldErrors.name}
              aria-describedby={fieldErrors.name ? "auth-name-error" : undefined}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => blurField("name")}
            />
            {fieldErrors.name && (
              <p id="auth-name-error" className={ERROR_CLASS}>
                {fieldErrors.name}
              </p>
            )}
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <label htmlFor="auth-email" className={LABEL_CLASS}>
            {t("fieldEmail")}
          </label>
          <input
            id="auth-email"
            className="input"
            type="email"
            autoComplete="email"
            inputMode="email"
            placeholder={t("fieldEmailPlaceholder")}
            value={email}
            aria-invalid={!!fieldErrors.email}
            aria-describedby={fieldErrors.email ? "auth-email-error" : undefined}
            onChange={(e) => setEmail(e.target.value)}
            onBlur={() => blurField("email")}
          />
          {fieldErrors.email && (
            <p id="auth-email-error" className={ERROR_CLASS}>
              {fieldErrors.email}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="auth-password" className={LABEL_CLASS}>
            {t("fieldPassword")}
          </label>
          <div className="relative">
            <input
              id="auth-password"
              className="input pr-11"
              type={showPassword ? "text" : "password"}
              autoComplete={isSignUp ? "new-password" : "current-password"}
              placeholder={isSignUp ? t("fieldPasswordPlaceholder") : undefined}
              value={password}
              aria-invalid={!!fieldErrors.password}
              aria-describedby={fieldErrors.password ? "auth-password-error" : undefined}
              onChange={(e) => setPassword(e.target.value)}
              onBlur={() => blurField("password")}
            />
            <button
              type="button"
              aria-label={showPassword ? t("hidePassword") : t("showPassword")}
              aria-pressed={showPassword}
              onClick={() => setShowPassword((v) => !v)}
              className="text-muted hover:text-ink focus-visible:ring-primary-soft absolute top-1/2 right-2.5 flex size-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px]"
            >
              {showPassword ? (
                <EyeSlash size={18} weight="light" aria-hidden />
              ) : (
                <Eye size={18} weight="light" aria-hidden />
              )}
            </button>
          </div>
          {fieldErrors.password && (
            <p id="auth-password-error" className={ERROR_CLASS}>
              {fieldErrors.password}
            </p>
          )}
        </div>

        <button type="submit" className="btn btn-primary mt-1 w-full" disabled={pending}>
          {pending
            ? isSignUp
              ? t("creating")
              : t("submitting")
            : isSignUp
              ? t("signUp")
              : t("signIn")}
        </button>
      </form>

      <div className="flex items-center gap-3" aria-hidden>
        <span className="bg-border h-px flex-1" />
        <span className="text-muted text-[11.5px] font-bold">{t("orDivider")}</span>
        <span className="bg-border h-px flex-1" />
      </div>

      <button type="button" className="btn btn-secondary w-full" disabled={pending} onClick={google}>
        <GoogleLogo size={17} aria-hidden />
        {pending ? t("googlePending") : t("googleButton")}
      </button>

      <p className="text-ink-2 text-center text-[13px] font-semibold">
        {isSignUp ? t("haveAccount") : t("noAccount")}{" "}
        <button
          type="button"
          className="text-primary hover:text-primary-hover focus-visible:ring-primary-soft cursor-pointer rounded font-extrabold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px]"
          onClick={() => switchMode(isSignUp ? "signin" : "signup")}
        >
          {isSignUp ? t("signIn") : t("signUp")}
        </button>
      </p>
    </section>
  );
}
