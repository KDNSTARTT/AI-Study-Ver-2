import { beforeEach, describe, expect, it, vi } from "vitest";

import { hashToken } from "@/lib/auth/session";

// The action suite mocks the D1 boundary (store + env + cookies + headers) and
// the email transport, keeping the real session/password/limiter/origin logic,
// so the asserted behavior is the wiring: who may sign in, when an OTP or a
// reset link is sent, what lands in the cookie, what the store receives.

const jar = vi.hoisted(() => {
  const entries = new Map<string, { value: string; options?: Record<string, unknown> }>();
  return {
    entries,
    get(name: string) {
      const entry = entries.get(name);
      return entry ? { name, value: entry.value } : undefined;
    },
    set(name: string, value: string, options?: Record<string, unknown>) {
      entries.set(name, { value, options });
    },
    delete(name: string) {
      entries.delete(name);
    },
    reset() {
      entries.clear();
    },
  };
});

const headerJar = vi.hoisted(() => {
  const entries = new Map<string, string>();
  return {
    entries,
    get(name: string) {
      return entries.get(name) ?? null;
    },
    reset() {
      entries.clear();
    },
  };
});

const emailState = vi.hoisted(() => ({
  sends: [] as { to: string; subject: string; text: string }[],
  failNext: false,
}));

const storeState = vi.hoisted(() => ({
  users: [] as {
    id: string;
    email: string;
    password_hash: string;
    full_name: string;
    email_verified: number;
  }[],
  sessions: new Map<string, { id: string; userId: string }>(),
  resetTokens: new Map<
    string,
    { id: string; userId: string; tokenHash: string; createdAt: string; expiresAt: string }
  >(),
  otpRows: new Map<
    string,
    { id: string; userId: string; codeHash: string; attempts: number; createdAt: string; expiresAt: string }
  >(),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: jar.get,
    set: jar.set,
    delete: jar.delete,
  })),
  headers: vi.fn(async () => ({
    get: headerJar.get,
  })),
}));

vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  },
}));

vi.mock("@/lib/cloudflare/config", () => ({
  d1Env: () => ({ accountId: "acct", databaseId: "db", apiToken: "tok" }),
}));

vi.mock("@/lib/email/email", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/email/email")>();
  return {
    ...actual,
    resolveEmailConfig: () => ({ apiKey: "test-key", from: "AI Study <noreply@example.com>" }),
    createResendTransport: () => ({
      async send(message: { to: string; subject: string; text: string }) {
        if (emailState.failNext) throw new Error("resend down");
        emailState.sends.push(message);
      },
    }),
  };
});

vi.mock("@/lib/auth/d1-store", () => ({
  createD1AuthStore: () => ({
    async findUserByEmail(email: string) {
      return storeState.users.find((user) => user.email === email) ?? null;
    },
    async findUserById(id: string) {
      return storeState.users.find((user) => user.id === id) ?? null;
    },
    async createUser(input: { email: string; passwordHash: string; fullName: string }) {
      const user = {
        id: `u-${storeState.users.length + 1}`,
        email: input.email,
        password_hash: input.passwordHash,
        full_name: input.fullName,
        email_verified: 0,
      };
      storeState.users.push(user);
      return user;
    },
    async setEmailVerified(userId: string, verified: number) {
      const user = storeState.users.find((u) => u.id === userId);
      if (user) user.email_verified = verified;
    },
    async updatePasswordHash(userId: string, passwordHash: string) {
      const user = storeState.users.find((u) => u.id === userId);
      if (user) user.password_hash = passwordHash;
    },
    async findByTokenHash(tokenHash: string) {
      const record = storeState.sessions.get(tokenHash);
      if (!record) return null;
      return { ...record, tokenHash, createdAt: "2026-10-31T00:00:00Z", expiresAt: "2026-12-30T00:00:00Z" };
    },
    async insert(record: { id: string; userId: string; tokenHash: string }) {
      storeState.sessions.set(record.tokenHash, { id: record.id, userId: record.userId });
    },
    async renew() {},
    async deleteByTokenHash(tokenHash: string) {
      storeState.sessions.delete(tokenHash);
    },
    async deleteExpired() {},
    async deleteAllForUser(userId: string) {
      for (const [tokenHash, record] of [...storeState.sessions]) {
        if (record.userId === userId) storeState.sessions.delete(tokenHash);
      }
    },
    resetTokens: {
      async insert(record: { id: string; userId: string; tokenHash: string; createdAt: string; expiresAt: string }) {
        storeState.resetTokens.set(record.tokenHash, { ...record });
      },
      async findByTokenHash(tokenHash: string) {
        return storeState.resetTokens.get(tokenHash) ?? null;
      },
      async deleteById(id: string) {
        for (const [tokenHash, record] of [...storeState.resetTokens]) {
          if (record.id === id) storeState.resetTokens.delete(tokenHash);
        }
      },
      async deleteAllForUser(userId: string) {
        for (const [tokenHash, record] of [...storeState.resetTokens]) {
          if (record.userId === userId) storeState.resetTokens.delete(tokenHash);
        }
      },
      async deleteExpired() {},
    },
    otp: {
      async insert(record: { id: string; userId: string; codeHash: string; attempts: number; createdAt: string; expiresAt: string }) {
        // Mirror the DB's one-live-row unique index.
        for (const [key, row] of [...storeState.otpRows]) {
          if (row.userId === record.userId) storeState.otpRows.delete(key);
        }
        storeState.otpRows.set(record.codeHash, { ...record });
      },
      async findCurrent(userId: string) {
        return [...storeState.otpRows.values()].find((row) => row.userId === userId) ?? null;
      },
      async deleteById(id: string) {
        for (const [key, row] of [...storeState.otpRows]) {
          if (row.id === id) storeState.otpRows.delete(key);
        }
      },
      async deleteAllForUser(userId: string) {
        for (const [key, row] of [...storeState.otpRows]) {
          if (row.userId === userId) storeState.otpRows.delete(key);
        }
      },
      async deleteExpired(nowIso: string) {
        for (const [key, row] of [...storeState.otpRows]) {
          if (row.expiresAt <= nowIso) storeState.otpRows.delete(key);
        }
      },
      async setAttempts(id: string, attempts: number) {
        const row = [...storeState.otpRows.values()].find((r) => r.id === id);
        if (row) row.attempts = attempts;
      },
    },
  }),
}));

import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { verifyPassword } from "@/lib/auth/password";
import {
  changePasswordAction,
  requestPasswordResetAction,
  resetPasswordAction,
  resendOtpAction,
  signInAction,
  signOutAction,
  signUpAction,
  verifyOtpAction,
} from "./auth";

async function seedUser(email: string, password: string, emailVerified = 1) {
  const { hashPassword } = await import("@/lib/auth/password");
  storeState.users.push({
    id: `u-${storeState.users.length + 1}`,
    email,
    password_hash: await hashPassword(password),
    full_name: "Tester",
    email_verified: emailVerified,
  });
}

function lastOtpCode(): string {
  const subject = emailState.sends[emailState.sends.length - 1].subject;
  const match = subject.match(/\b(\d{6})\b/);
  if (!match) throw new Error(`no OTP code in subject: ${subject}`);
  return match[1];
}

function resetTokenFromLastEmail(): string {
  const text = emailState.sends[emailState.sends.length - 1].text;
  const match = text.match(/token=([A-Za-z0-9_-]+)/);
  if (!match) throw new Error(`no reset token in email: ${text}`);
  return match[1];
}

beforeEach(() => {
  jar.reset();
  headerJar.reset();
  headerJar.entries.set("host", "localhost:3000");
  storeState.users.length = 0;
  storeState.sessions.clear();
  storeState.resetTokens.clear();
  storeState.otpRows.clear();
  emailState.sends.length = 0;
  emailState.failNext = false;
});

describe("signInAction", () => {
  it("signs in with the right password and sets the session cookie", async () => {
    await seedUser("student@example.com", "right-password");

    const result = await signInAction("Student@Example.com", "right-password");

    expect(result).toEqual({ ok: true });
    const cookie = jar.entries.get(SESSION_COOKIE_NAME);
    expect(cookie).toBeDefined();
    // 30 days in seconds, httpOnly + lax always, secure only in production
    // (vitest runs with NODE_ENV=test).
    expect(cookie?.options).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      secure: false,
      maxAge: 30 * 24 * 60 * 60,
    });
    // The cookie carries the raw token; the store only ever saw its hash.
    expect(storeState.sessions.has(hashToken(cookie!.value))).toBe(true);
  });

  it("answers invalid_credentials for a wrong password without setting a cookie", async () => {
    await seedUser("student@example.com", "right-password");

    const result = await signInAction("student@example.com", "wrong-password");

    expect(result).toEqual({ ok: false, error: "invalid_credentials" });
    expect(jar.entries.size).toBe(0);
  });

  it("gives an unknown email the same error as a wrong password", async () => {
    const unknown = await signInAction("ghost@example.com", "whatever");
    await seedUser("student@example.com", "right-password");
    const wrongPassword = await signInAction("student@example.com", "nope");

    expect(unknown).toEqual({ ok: false, error: "invalid_credentials" });
    expect(wrongPassword).toEqual({ ok: false, error: "invalid_credentials" });
  });

  it("routes an unverified account to the OTP screen and re-sends the code", async () => {
    await seedUser("pending@example.com", "right-password", 0);

    const result = await signInAction("pending@example.com", "right-password");

    expect(result).toEqual({ ok: false, error: "unverified" });
    expect(jar.entries.size).toBe(0);
    expect(emailState.sends).toHaveLength(1);
    expect(emailState.sends[0].to).toBe("pending@example.com");
    expect(lastOtpCode()).toMatch(/^\d{6}$/);
    expect(storeState.otpRows.size).toBe(1);
  });

  it("blocks the 11th attempt on one email within the window", async () => {
    await seedUser("spammer@example.com", "right-password");

    for (let i = 0; i < 10; i += 1) {
      await signInAction("spammer@example.com", "wrong");
    }
    const blocked = await signInAction("spammer@example.com", "right-password");

    expect(blocked).toEqual({ ok: false, error: "rate_limited" });
  });
});

describe("signUpAction", () => {
  it("creates the user unverified, sends an OTP email and starts NO session", async () => {
    const result = await signUpAction({
      email: "  New.User@Example.COM ",
      password: "bright-future",
      fullName: "Minh Anh",
    });

    expect(result).toEqual({ ok: true, needsVerification: true });
    expect(storeState.users[0]).toMatchObject({
      email: "new.user@example.com",
      full_name: "Minh Anh",
      email_verified: 0,
    });
    expect(jar.entries.size).toBe(0);
    expect(emailState.sends).toHaveLength(1);
    expect(emailState.sends[0].to).toBe("new.user@example.com");
    expect(lastOtpCode()).toMatch(/^\d{6}$/);
    expect(storeState.otpRows.size).toBe(1);
  });

  it("stores a blank name verbatim (the handle_new_user chain keeps '' — display falls back to 'student' at read time)", async () => {
    await signUpAction({ email: "fallback@example.com", password: "bright-future", fullName: "  " });

    expect(storeState.users[0].full_name).toBe("");
  });

  it("surfaces email_failed when the send fails, with the account already created (sign-in re-sends the OTP)", async () => {
    emailState.failNext = true;

    const result = await signUpAction({ email: "send-fail@example.com", password: "bright-future", fullName: "X" });

    expect(result).toEqual({ ok: false, error: "email_failed" });
    expect(storeState.users[0].email).toBe("send-fail@example.com");
    expect(jar.entries.size).toBe(0);
  });

  it("dev fallback (NODE_ENV=development only): a failed delivery prints the rendered body and sign-up completes", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    emailState.failNext = true;
    try {
      const result = await signUpAction({ email: "dev-fallback@example.com", password: "bright-future", fullName: "X" });

      // The flow completes: the code reaches the developer via the console notice.
      expect(result).toEqual({ ok: true, needsVerification: true });
      expect(storeState.users[0].email).toBe("dev-fallback@example.com");
      const notice = warn.mock.calls.map((call) => String(call[0])).join("\n");
      expect(notice).toContain("DEV FALLBACK");
      expect(notice).toContain("dev-fallback@example.com");
      // The failed send never reaches emailState.sends, so the code is read
      // back out of the notice itself — and proving it verifies ties the
      // printed code to the OTP row actually created.
      const code = (notice.match(/\b\d{6}\b/) ?? [])[0];
      if (!code) throw new Error("dev fallback notice carries no 6-digit OTP code");
      const verified = await verifyOtpAction("dev-fallback@example.com", code);
      expect(verified).toEqual({ ok: true });
    } finally {
      warn.mockRestore();
      error.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it("rejects a duplicate email without touching the existing user or sending anything", async () => {
    await seedUser("taken@example.com", "right-password");

    const result = await signUpAction({
      email: "Taken@Example.com",
      password: "bright-future",
      fullName: "Second",
    });

    expect(result).toEqual({ ok: false, error: "email_taken" });
    expect(storeState.users).toHaveLength(1);
    expect(emailState.sends).toHaveLength(0);
  });

  it("rejects a too-short password before any store write", async () => {
    const result = await signUpAction({
      email: "short@example.com",
      password: "abc",
      fullName: "X",
    });

    expect(result).toEqual({ ok: false, error: "generic" });
    expect(storeState.users).toHaveLength(0);
  });
});

describe("verifyOtpAction", () => {
  it("verifies the code, marks the email verified and signs the user in", async () => {
    await signUpAction({ email: "verify-me@example.com", password: "bright-future", fullName: "Sinh viên" });
    const code = lastOtpCode();

    const result = await verifyOtpAction("verify-me@example.com", code);

    expect(result).toEqual({ ok: true });
    expect(storeState.users[0].email_verified).toBe(1);
    expect(storeState.otpRows.size).toBe(0);
    expect(jar.entries.has(SESSION_COOKIE_NAME)).toBe(true);
  });

  it("answers otp_invalid for a wrong code and otp_locked after the 5th failure", async () => {
    await signUpAction({ email: "attempts@example.com", password: "bright-future", fullName: "S" });

    for (let i = 0; i < 4; i += 1) {
      expect(await verifyOtpAction("attempts@example.com", "000000")).toEqual({
        ok: false,
        error: "otp_invalid",
      });
    }
    expect(await verifyOtpAction("attempts@example.com", "000000")).toEqual({
      ok: false,
      error: "otp_locked",
    });
    expect(jar.entries.size).toBe(0);
  });

  it("answers otp_expired once the 10-minute window passes", async () => {
    await signUpAction({ email: "stale@example.com", password: "bright-future", fullName: "S" });
    const row = [...storeState.otpRows.values()][0];
    row.expiresAt = "2026-01-01T00:00:00Z";

    expect(await verifyOtpAction("stale@example.com", lastOtpCode())).toEqual({
      ok: false,
      error: "otp_expired",
    });
    expect(storeState.otpRows.size).toBe(0);
  });

  it("answers otp_invalid for an unknown email (no enumeration signal beyond the flow itself)", async () => {
    expect(await verifyOtpAction("ghost@example.com", "123456")).toEqual({
      ok: false,
      error: "otp_invalid",
    });
  });
});

describe("resendOtpAction", () => {
  it("re-sends the code and replaces the previous row", async () => {
    await signUpAction({ email: "resend@example.com", password: "bright-future", fullName: "S" });

    const result = await resendOtpAction("resend@example.com");

    expect(result).toEqual({ ok: true });
    expect(emailState.sends).toHaveLength(2);
    expect(storeState.otpRows.size).toBe(1);
  });

  it("answers ok for an unknown email without sending anything (anti-enumeration)", async () => {
    const result = await resendOtpAction("ghost@example.com");

    expect(result).toEqual({ ok: true });
    expect(emailState.sends).toHaveLength(0);
  });
});

describe("requestPasswordResetAction", () => {
  it("sends a reset link carrying the origin and the token", async () => {
    await seedUser("reset-me@example.com", "old-password");

    const result = await requestPasswordResetAction("Reset-Me@Example.com");

    expect(result).toEqual({ ok: true });
    expect(emailState.sends).toHaveLength(1);
    expect(emailState.sends[0].text).toContain("http://localhost:3000/reset-password?token=");
    expect(storeState.resetTokens.size).toBe(1);
  });

  it("answers ok for an unknown email without sending anything (anti-enumeration)", async () => {
    const result = await requestPasswordResetAction("ghost@example.com");

    expect(result).toEqual({ ok: true });
    expect(emailState.sends).toHaveLength(0);
    expect(storeState.resetTokens.size).toBe(0);
  });

  it("blocks the 11th reset request for one email within the window", async () => {
    await seedUser("reset-spam@example.com", "old-password");

    for (let i = 0; i < 10; i += 1) {
      await requestPasswordResetAction("reset-spam@example.com");
    }
    const blocked = await requestPasswordResetAction("reset-spam@example.com");

    expect(blocked).toEqual({ ok: false, error: "rate_limited" });
  });
});

describe("resetPasswordAction", () => {
  async function requestReset(email: string) {
    await requestPasswordResetAction(email);
    return resetTokenFromLastEmail();
  }

  it("resets the password, marks the email verified, revokes all old sessions and signs the user in fresh", async () => {
    await seedUser("finish@example.com", "old-password");
    await signInAction("finish@example.com", "old-password");
    const oldCookie = jar.entries.get(SESSION_COOKIE_NAME)!.value;
    const token = await requestReset("finish@example.com");

    const result = await resetPasswordAction(token, "brand-new-password");

    expect(result).toEqual({ ok: true });
    const user = storeState.users[0];
    expect(user.email_verified).toBe(1);
    // The new password works; the old one does not.
    expect(await verifyPassword("brand-new-password", user.password_hash)).toBe(true);
    expect(await verifyPassword("old-password", user.password_hash)).toBe(false);
    // Every pre-reset session died; exactly one fresh session exists.
    expect(storeState.sessions.has(hashToken(oldCookie))).toBe(false);
    expect(storeState.sessions.size).toBe(1);
    expect(storeState.resetTokens.size).toBe(0);
  });

  it("rejects a new password equal to the old one WITHOUT burning the token", async () => {
    await seedUser("same@example.com", "old-password");
    const token = await requestReset("same@example.com");

    const result = await resetPasswordAction(token, "old-password");

    expect(result).toEqual({ ok: false, error: "same_password" });
    expect(storeState.resetTokens.size).toBe(1);
    expect(storeState.users[0].password_hash).not.toBe("old-password");
    expect(jar.entries.size).toBe(0);
  });

  it("answers reset_invalid for an unknown token", async () => {
    const result = await resetPasswordAction("not-a-real-token", "brand-new-password");

    expect(result).toEqual({ ok: false, error: "reset_invalid" });
    expect(jar.entries.size).toBe(0);
  });

  it("rejects a too-short password before touching the token", async () => {
    await seedUser("short2@example.com", "old-password");
    const token = await requestReset("short2@example.com");

    const result = await resetPasswordAction(token, "abc");

    expect(result).toEqual({ ok: false, error: "generic" });
    expect(storeState.resetTokens.size).toBe(1);
  });

  it("a second use of the same token answers reset_invalid (single-use)", async () => {
    await seedUser("once@example.com", "old-password");
    const token = await requestReset("once@example.com");
    await resetPasswordAction(token, "brand-new-password");

    const reused = await resetPasswordAction(token, "another-password");

    expect(reused).toEqual({ ok: false, error: "reset_invalid" });
  });

  it("lets a Google-only account (non-scrypt sentinel hash) set its first password", async () => {
    storeState.users.push({
      id: "u-google",
      email: "google-only@example.com",
      password_hash: "oauth-sentinel-not-scrypt",
      full_name: "Google User",
      email_verified: 1,
    });
    const token = await requestReset("google-only@example.com");

    const result = await resetPasswordAction(token, "first-password");

    expect(result).toEqual({ ok: true });
    expect(await verifyPassword("first-password", storeState.users[0].password_hash)).toBe(true);
  });
});

describe("changePasswordAction", () => {
  it("changes the password with the correct current one and keeps the session", async () => {
    await seedUser("changer@example.com", "current-password");
    await signInAction("changer@example.com", "current-password");
    const cookie = jar.entries.get(SESSION_COOKIE_NAME)!.value;

    const result = await changePasswordAction("current-password", "next-password");

    expect(result).toEqual({ ok: true });
    expect(await verifyPassword("next-password", storeState.users[0].password_hash)).toBe(true);
    // Unlike a reset, the current session survives a self-service change.
    expect(storeState.sessions.has(hashToken(cookie))).toBe(true);
  });

  it("answers wrong_current_password without changing anything", async () => {
    await seedUser("wrong-current@example.com", "current-password");
    await signInAction("wrong-current@example.com", "current-password");

    const result = await changePasswordAction("wrong", "next-password");

    expect(result).toEqual({ ok: false, error: "wrong_current_password" });
    expect(await verifyPassword("current-password", storeState.users[0].password_hash)).toBe(true);
  });

  it("answers same_password when the new password equals the current one", async () => {
    await seedUser("same-cp@example.com", "current-password");
    await signInAction("same-cp@example.com", "current-password");

    expect(await changePasswordAction("current-password", "current-password")).toEqual({
      ok: false,
      error: "same_password",
    });
  });

  it("answers generic without a session", async () => {
    expect(await changePasswordAction("current", "next-password")).toEqual({
      ok: false,
      error: "generic",
    });
  });
});

describe("signOutAction", () => {
  it("revokes the session, clears the cookie and redirects to /sign-in", async () => {
    await seedUser("student@example.com", "right-password");
    await signInAction("student@example.com", "right-password");
    const cookieValue = jar.entries.get(SESSION_COOKIE_NAME)!.value;

    await expect(signOutAction()).rejects.toThrow("NEXT_REDIRECT:/sign-in");

    expect(jar.entries.has(SESSION_COOKIE_NAME)).toBe(false);
    expect(storeState.sessions.has(hashToken(cookieValue))).toBe(false);
  });
});
