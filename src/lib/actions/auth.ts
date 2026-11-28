"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { normalizeEmail } from "@/lib/auth/email";
import { createAuthLimiter } from "@/lib/auth/limiter";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { passwordChangeStore } from "@/lib/auth/password-change";
import { createOtp, verifyOtp } from "@/lib/auth/otp";
import { createResetToken } from "@/lib/auth/reset-token";
import {
  createSession,
  hashToken,
  revokeSession,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/session";
import { setSessionCookie } from "@/lib/auth/session-cookie";
import { createD1AuthStore } from "@/lib/auth/d1-store";
import { d1Env } from "@/lib/cloudflare/config";
import { D1Client } from "@/lib/cloudflare/d1-client";
import { createResendTransport, devDeliveryFallbackNotice, resolveAppOrigin, resolveEmailConfig, type EmailMessage } from "@/lib/email/email";
import { buildOtpEmail, buildPasswordResetEmail } from "@/lib/email/templates";
import { displayNameFromAuthUser } from "@/lib/data-provider";

// Error keys the forms map to catalog strings (never raw provider text).
export type AuthError =
  | "invalid_credentials"
  | "email_taken"
  | "rate_limited"
  | "generic"
  // phase 9a: sign-up OTP verification.
  | "unverified"
  | "otp_invalid"
  | "otp_expired"
  | "otp_locked"
  // phase 9a: password reset + change.
  | "reset_invalid"
  | "same_password"
  | "wrong_current_password"
  // phase 9a: the send itself failed (config / network / provider rejection).
  | "email_failed";

export interface SignInResult {
  ok: boolean;
  error?: AuthError;
}

export interface SignUpResult {
  ok: boolean;
  /** The account exists but needs the emailed OTP; the client routes to /verify-email. */
  needsVerification?: boolean;
  error?: AuthError;
}

export interface OtpResult {
  ok: boolean;
  error?: AuthError;
}

export interface PasswordActionResult {
  ok: boolean;
  error?: AuthError;
}

// Per-process brute-force limiters, keyed by the normalized email (phase 8
// audit P1): one shared for credential checks, one per email-sending surface
// (phase 9a: "every send is rate-limited per email").
const authLimiter = createAuthLimiter();
const otpSendLimiter = createAuthLimiter();
const resetSendLimiter = createAuthLimiter();
const passwordChangeSendLimiter = createAuthLimiter();

// d1Env() is null only in a dev setup without the D1 vars (mock mode), where
// no auth store exists to check against; in production it throws instead of
// half-serving.
function authClient(): D1Client | null {
  const env = d1Env();
  return env ? new D1Client(env) : null;
}

// The email seam: config resolves at call time (builds stay key-free); a
// missing/misconfigured env surfaces as email_failed, never as a crash.
// Dev exception (NODE_ENV=development only): a delivery the provider cannot
// complete (the Resend sandbox delivers to the account owner's address only)
// prints the rendered body to the server console and reports handled, so
// sign-up and password reset stay verifiable locally. Production and tests
// always map the failure to email_failed.
function isDevEmailFallback(): boolean {
  return process.env.NODE_ENV === "development";
}

function emailTransport(): { send(message: EmailMessage): Promise<boolean> } | null {
  try {
    const config = resolveEmailConfig();
    const transport = createResendTransport(config);
    return {
      async send(message) {
        try {
          await transport.send(message);
          return true;
        } catch (error) {
          // The user sees email_failed; this line is the diagnostic trace.
          console.error("[email] send failed:", error instanceof Error ? error.message : error);
          if (isDevEmailFallback()) {
            console.warn(devDeliveryFallbackNotice(message));
            return true;
          }
          return false;
        }
      },
    };
  } catch (error) {
    console.error("[email] config invalid:", error instanceof Error ? error.message : error);
    return null;
  }
}

async function sendEmail(message: EmailMessage): Promise<boolean> {
  const email = emailTransport();
  if (!email) {
    if (isDevEmailFallback()) {
      console.warn(devDeliveryFallbackNotice(message));
      return true;
    }
    return false;
  }
  return email.send(message);
}

// Dev fallback origin for links (production requires APP_BASE_URL and throws,
// which the callers map to email_failed).
async function emailOrigin(): Promise<string> {
  const headerList = await headers();
  const host = headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "";
  const proto = headerList.get("x-forwarded-proto") ?? "http";
  return resolveAppOrigin({
    isProduction: process.env.NODE_ENV === "production",
    appBaseUrl: process.env.APP_BASE_URL ?? "",
    requestOrigin: host ? `${proto}://${host}` : "",
  });
}

export async function signInAction(email: string, password: string): Promise<SignInResult> {
  const client = authClient();
  if (!client) return { ok: false, error: "generic" };

  const normalized = normalizeEmail(email);
  if (!authLimiter.check(normalized).allowed) return { ok: false, error: "rate_limited" };

  const store = createD1AuthStore(client);
  const user = await store.findUserByEmail(normalized);
  // One error for unknown email and wrong password alike: the store lookup
  // must not reveal which accounts exist.
  if (!user || !(await verifyPassword(password, user.password_hash))) {
    return { ok: false, error: "invalid_credentials" };
  }

  if (user.email_verified === 0) {
    // Correct credentials for an unverified account: re-send the OTP
    // (rate-limited, best-effort — the verify screen offers an explicit
    // resend that surfaces failures) and route the client to verification.
    if (otpSendLimiter.check(normalized).allowed) {
      const { code } = await createOtp(store.otp, user.id);
      await sendEmail({ to: normalized, ...buildOtpEmail({ code }) });
    }
    return { ok: false, error: "unverified" };
  }

  let issued = false;
  const created = await createSession({
    ...store,
    async insert(record) {
      issued = await store.insertIfPasswordCurrent(record, user.password_hash);
    },
  }, user.id);
  if (!issued) return { ok: false, error: "invalid_credentials" };
  await setSessionCookie(created.token);
  return { ok: true };
}

export async function signUpAction(input: {
  email: string;
  password: string;
  fullName: string;
}): Promise<SignUpResult> {
  const client = authClient();
  if (!client) return { ok: false, error: "generic" };

  const normalized = normalizeEmail(input.email);
  if (!normalized || input.password.length < 6) return { ok: false, error: "generic" };
  if (!authLimiter.check(normalized).allowed) return { ok: false, error: "rate_limited" };
  if (!otpSendLimiter.check(normalized).allowed) return { ok: false, error: "rate_limited" };

  const store = createD1AuthStore(client);
  if (await store.findUserByEmail(normalized)) return { ok: false, error: "email_taken" };

  const user = await store.createUser({
    email: normalized,
    passwordHash: await hashPassword(input.password),
    fullName: displayNameFromAuthUser({ full_name: input.fullName.trim() }, normalized),
  });

  // Phase 9a: the session starts only after the emailed OTP verifies the
  // address. A failed send leaves the account created but unverified —
  // signing in with the right password re-sends the code.
  const { code } = await createOtp(store.otp, user.id);
  const sent = await sendEmail({ to: normalized, ...buildOtpEmail({ code }) });
  if (!sent) return { ok: false, error: "email_failed" };
  return { ok: true, needsVerification: true };
}

export async function verifyOtpAction(email: string, code: string): Promise<OtpResult> {
  const client = authClient();
  if (!client) return { ok: false, error: "generic" };

  const normalized = normalizeEmail(email);
  if (!normalized || !/^\d{6}$/.test(code.trim())) return { ok: false, error: "otp_invalid" };

  const store = createD1AuthStore(client);
  const user = await store.findUserByEmail(normalized);
  if (!user || user.email_verified !== 0) return { ok: false, error: "otp_invalid" };

  const result = await verifyOtp(store.otp, user.id, code.trim());
  if (!result.ok) {
    return {
      ok: false,
      error:
        result.reason === "expired" ? "otp_expired" : result.reason === "locked" ? "otp_locked" : "otp_invalid",
    };
  }

  await store.setEmailVerified(user.id, 1);
  const created = await createSession(store, user.id);
  await setSessionCookie(created.token);
  return { ok: true };
}

export async function resendOtpAction(email: string): Promise<OtpResult> {
  const client = authClient();
  if (!client) return { ok: false, error: "generic" };

  const normalized = normalizeEmail(email);
  if (!otpSendLimiter.check(normalized).allowed) return { ok: false, error: "rate_limited" };

  const store = createD1AuthStore(client);
  const user = await store.findUserByEmail(normalized);
  // Anti-enumeration: the answer is ok whether or not the account exists.
  if (user?.email_verified === 0) {
    const { code } = await createOtp(store.otp, user.id);
    const sent = await sendEmail({ to: normalized, ...buildOtpEmail({ code }) });
    if (!sent) return { ok: false, error: "email_failed" };
  }
  return { ok: true };
}

export async function requestPasswordResetAction(email: string): Promise<PasswordActionResult> {
  const client = authClient();
  if (!client) return { ok: false, error: "generic" };

  const normalized = normalizeEmail(email);
  if (!normalized) return { ok: true };
  if (!resetSendLimiter.check(normalized).allowed) return { ok: false, error: "rate_limited" };

  const store = createD1AuthStore(client);
  const user = await store.findUserByEmail(normalized);
  // Anti-enumeration: unknown emails answer ok with no send. (Existence is
  // anyway visible through sign-up's email_taken — this softens, not seals.)
  if (!user) return { ok: true };

  const { token } = await createResetToken(store.resetTokens, user.id);
  let origin: string;
  try {
    origin = await emailOrigin();
  } catch {
    return { ok: false, error: "email_failed" };
  }
  const sent = await sendEmail({
    to: normalized,
    ...buildPasswordResetEmail({ resetUrl: `${origin}/reset-password?token=${encodeURIComponent(token)}` }),
  });
  if (!sent) return { ok: false, error: "email_failed" };
  return { ok: true };
}

export async function resetPasswordAction(token: string, newPassword: string): Promise<PasswordActionResult> {
  const client = authClient();
  if (!client) return { ok: false, error: "generic" };
  if (!token || newPassword.length < 6) return { ok: false, error: "generic" };

  const store = createD1AuthStore(client);
  // Differ-check against the stored scrypt hash BEFORE burning the
  // single-use token, so a typo costs a retry, not a new email.
  const tokenHash = hashToken(token);
  const record = await store.resetTokens.findByTokenHash(tokenHash);
  if (!record || record.expiresAt <= new Date().toISOString()) return { ok: false, error: "reset_invalid" };
  const user = await store.findUserById(record.userId);
  if (!user) return { ok: false, error: "reset_invalid" };
  if (await verifyPassword(newPassword, user.password_hash)) {
    return { ok: false, error: "same_password" };
  }

  const newHash = await hashPassword(newPassword);
  if (!(await store.applyPasswordReset(user.id, tokenHash, user.password_hash, newHash, new Date().toISOString()))) {
    return { ok: false, error: "reset_invalid" };
  }
  let issued = false;
  const created = await createSession({
    ...store,
    async insert(record) {
      issued = await store.insertIfPasswordCurrent(record, newHash);
    },
  }, user.id);
  if (!issued) return { ok: false, error: "reset_invalid" };
  await setSessionCookie(created.token);
  return { ok: true };
}

async function passwordChangeContext() {
  const client = authClient();
  if (!client) return null;

  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  const store = createD1AuthStore(client);
  const session = await store.findByTokenHash(hashToken(token));
  if (!session || session.expiresAt <= new Date().toISOString()) return null;

  const user = await store.findUserById(session.userId);
  return user ? { user, pending: passwordChangeStore(client, session, token) } : null;
}

export async function requestPasswordChangeAction(
  currentPassword: string,
  newPassword: string,
): Promise<{ ok: true; requestId: string } | { ok: false; error: AuthError }> {
  if (typeof currentPassword !== "string" || typeof newPassword !== "string" || newPassword.length < 6) {
    return { ok: false, error: "generic" };
  }
  const context = await passwordChangeContext();
  if (!context) return { ok: false, error: "generic" };
  const { user, pending } = context;
  if (!passwordChangeSendLimiter.check(user.email).allowed) return { ok: false, error: "rate_limited" };
  if (!(await verifyPassword(currentPassword, user.password_hash))) {
    return { ok: false, error: "wrong_current_password" };
  }
  if (await verifyPassword(newPassword, user.password_hash)) {
    return { ok: false, error: "same_password" };
  }

  const request = await pending.start(user.password_hash, await hashPassword(newPassword));
  if (!request) return { ok: false, error: "generic" };
  const sent = await sendEmail({ to: user.email, ...buildOtpEmail({ code: request.code, purpose: "password-change" }) });
  return sent ? { ok: true, requestId: request.requestId } : { ok: false, error: "email_failed" };
}

export async function resendPasswordChangeOtpAction(requestId: string): Promise<PasswordActionResult> {
  if (typeof requestId !== "string" || !requestId) return { ok: false, error: "otp_invalid" };
  const context = await passwordChangeContext();
  if (!context) return { ok: false, error: "generic" };
  const { user, pending } = context;
  if (!passwordChangeSendLimiter.check(user.email).allowed) return { ok: false, error: "rate_limited" };
  const result = await pending.resend(requestId, (code) =>
    sendEmail({ to: user.email, ...buildOtpEmail({ code, purpose: "password-change" }) }),
  );
  if (result === "sent") return { ok: true };
  return { ok: false, error: result === "email_failed" ? "email_failed" : "otp_invalid" };
}

export async function changePasswordAction(requestId: string, code?: string): Promise<PasswordActionResult> {
  if (typeof requestId !== "string" || !requestId || typeof code !== "string" || !/^\d{6}$/.test(code.trim())) {
    return { ok: false, error: "otp_invalid" };
  }
  const context = await passwordChangeContext();
  if (!context) return { ok: false, error: "generic" };
  const result = await context.pending.confirm(requestId, code.trim());
  if (result === "confirmed") return { ok: true };
  if (result === "expired") return { ok: false, error: "otp_expired" };
  return { ok: false, error: result === "locked" ? "otp_locked" : "otp_invalid" };
}

export async function signOutAction(): Promise<void> {
  const client = authClient();
  const jar = await cookies();
  if (client) {
    const store = createD1AuthStore(client);
    await revokeSession(store, jar.get(SESSION_COOKIE_NAME)?.value);
  }
  jar.delete(SESSION_COOKIE_NAME);
  redirect("/sign-in");
}
