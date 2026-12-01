import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createD1AuthStore } from "@/lib/auth/d1-store";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { createSession, hashToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { D1Client } from "@/lib/cloudflare/d1-client";
import { createTestDb, sqliteTransport } from "@/lib/cloudflare/sqlite-testing";

import {
  changePasswordAction,
  requestPasswordChangeAction,
  resendPasswordChangeOtpAction,
  verifyOtpAction,
} from "./auth";

const io = vi.hoisted(() => ({
  token: undefined as string | undefined,
  email: vi.fn<(message: { to: string; subject: string; text: string }) => Promise<void>>(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => name === SESSION_COOKIE_NAME ? { value: io.token } : undefined,
  }),
}));
vi.mock("@/lib/cloudflare/config", () => ({
  d1Env: () => ({ accountId: "acct", databaseId: "db", apiToken: "tok" }),
}));
vi.mock("@/lib/email/email", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/email/email")>()),
  resolveEmailConfig: () => ({ apiKey: "test", from: "test@example.com" }),
  createResendTransport: () => ({ send: io.email }),
}));

let db: ReturnType<typeof createTestDb>;
let store: ReturnType<typeof createD1AuthStore>;
let owner: Awaited<ReturnType<typeof seed>>;
let fixture = 0;

async function seed(password = "current-password") {
  const user = await store.createUser({
    email: `change-${++fixture}@example.com`,
    passwordHash: await hashPassword(password),
    fullName: "Student",
    emailVerified: 1,
  });
  const session = await createSession(store, user.id);
  return { user, session };
}

function lastCode() {
  return io.email.mock.lastCall![0].text.match(/\b\d{6}\b/)![0];
}

async function request(password = "next-password") {
  const result = await requestPasswordChangeAction("current-password", password);
  if (!result.ok) throw new Error(`OTP request failed: ${result.error}`);
  return { requestId: result.requestId, code: lastCode() };
}

async function ownerPasswordIs(password: string) {
  const user = await store.findUserById(owner.user.id);
  return verifyPassword(password, user!.password_hash);
}

beforeEach(async () => {
  db = createTestDb();
  const transport = sqliteTransport(db);
  vi.stubGlobal("fetch", transport);
  store = createD1AuthStore(new D1Client({ accountId: "acct", databaseId: "db", apiToken: "tok" }, transport));
  io.email.mockReset().mockResolvedValue(undefined);
  owner = await seed();
  io.token = owner.session.token;
});

afterEach(() => {
  vi.unstubAllGlobals();
  db.close();
});

describe("password change by email OTP through D1", () => {
  it("requires the current password and an OTP, then changes the password once while keeping sessions", async () => {
    const otherSession = await createSession(store, owner.user.id);
    const { requestId, code } = await request();
    expect(io.email.mock.lastCall![0]).toMatchObject({
      to: owner.user.email,
      subject: expect.stringMatching(/đổi mật khẩu/i),
    });
    expect(await ownerPasswordIs("current-password")).toBe(true);
    expect(await changePasswordAction(requestId)).toEqual({ ok: false, error: "otp_invalid" });
    expect(await verifyOtpAction(owner.user.email, code)).toEqual({ ok: false, error: "otp_invalid" });

    expect(await changePasswordAction(requestId, code)).toEqual({ ok: true });
    expect(await ownerPasswordIs("next-password")).toBe(true);
    expect(await store.findByTokenHash(hashToken(owner.session.token))).not.toBeNull();
    expect(await store.findByTokenHash(hashToken(otherSession.token))).not.toBeNull();
    expect(await changePasswordAction(requestId, code)).toEqual({ ok: false, error: "otp_invalid" });
    expect(db.prepare("select count(*) as n from password_change_requests").get()).toEqual({ n: 0 });
  });

  it("rejects the wrong current password, the same new password, Google-only credentials and a missing session", async () => {
    expect(await requestPasswordChangeAction("incorrect", "next-password")).toEqual({ ok: false, error: "wrong_current_password" });
    expect(await requestPasswordChangeAction("current-password", "current-password")).toEqual({ ok: false, error: "same_password" });
    await store.updatePasswordHash(owner.user.id, "oauth-sentinel");
    expect(await requestPasswordChangeAction("current-password", "next-password")).toEqual({ ok: false, error: "wrong_current_password" });
    io.token = undefined;
    expect(await requestPasswordChangeAction("current-password", "next-password")).toEqual({ ok: false, error: "generic" });
    expect(io.email).not.toHaveBeenCalled();
  });

  it("counts simultaneous wrong guesses and locks the OTP at five attempts", async () => {
    const { requestId, code } = await request();
    const wrongCode = code === "000000" ? "111111" : "000000";
    const results = await Promise.all(
      Array.from({ length: 5 }, () => changePasswordAction(requestId, wrongCode)),
    );
    expect(results.filter((result) => result.error === "otp_invalid")).toHaveLength(4);
    expect(results.filter((result) => result.error === "otp_locked")).toHaveLength(1);
    expect(await changePasswordAction(requestId, code)).toEqual({ ok: false, error: "otp_locked" });
    expect(await ownerPasswordIs("current-password")).toBe(true);
  });

  it("rejects a code at its expiration boundary and resends for the same password", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const { requestId, code } = await request();
      vi.setSystemTime(Date.now() + 10 * 60 * 1000);
      expect(await changePasswordAction(requestId, code)).toEqual({ ok: false, error: "otp_expired" });
      expect(await resendPasswordChangeOtpAction(requestId)).toEqual({ ok: true });
      const renewed = lastCode();
      expect(renewed).not.toBe(code);
      expect(await changePasswordAction(requestId, code)).toEqual({ ok: false, error: "otp_invalid" });
      expect(await changePasswordAction(requestId, renewed)).toEqual({ ok: true });
      expect(await ownerPasswordIs("next-password")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("isolates the request from other accounts and other sessions of the same account", async () => {
    const { requestId, code } = await request();
    const other = await seed();
    const sameUserSession = await createSession(store, owner.user.id);
    for (const token of [other.session.token, sameUserSession.token]) {
      io.token = token;
      expect(await changePasswordAction(requestId, code)).toEqual({ ok: false, error: "otp_invalid" });
      expect(await resendPasswordChangeOtpAction(requestId)).toEqual({ ok: false, error: "otp_invalid" });
    }
    expect(io.email).toHaveBeenCalledTimes(1);
    io.token = owner.session.token;
    expect(await changePasswordAction(requestId, code)).toEqual({ ok: true });
    expect((await store.findUserById(other.user.id))!.password_hash).toBe(other.user.password_hash);
  });

  it("keeps the original code, expiry and attempt count when sending a replacement fails", async () => {
    const { requestId, code } = await request();
    const wrongCode = code === "000000" ? "111111" : "000000";
    await changePasswordAction(requestId, wrongCode);
    const readPending = db.prepare("select code_hash, expires_at, attempts from password_change_requests");
    const before = readPending.get();
    expect(before).toMatchObject({ attempts: 1 });
    io.email.mockRejectedValueOnce(new Error("delivery refused"));

    expect(await resendPasswordChangeOtpAction(requestId)).toEqual({ ok: false, error: "email_failed" });
    expect(readPending.get()).toEqual(before);
    expect(await ownerPasswordIs("current-password")).toBe(true);
    expect(await changePasswordAction(requestId, code)).toEqual({ ok: true });
    expect(await ownerPasswordIs("next-password")).toBe(true);
  });

  it("does not activate a replacement after the original code was confirmed during delivery", async () => {
    const { requestId, code } = await request();
    const started = Promise.withResolvers<void>();
    const delivered = Promise.withResolvers<void>();
    io.email.mockImplementationOnce(() => {
      started.resolve();
      return delivered.promise;
    });

    const resend = resendPasswordChangeOtpAction(requestId);
    await started.promise;
    try {
      expect(await changePasswordAction(requestId, code)).toEqual({ ok: true });
    } finally {
      delivered.resolve();
      await resend;
    }
    expect(await resend).toEqual({ ok: false, error: "otp_invalid" });
    expect(await changePasswordAction(requestId, lastCode())).toEqual({ ok: false, error: "otp_invalid" });
    expect(await ownerPasswordIs("next-password")).toBe(true);
  });

  it("does not overwrite a replacement already activated by another resend", async () => {
    const { requestId } = await request();
    const started = Promise.withResolvers<void>();
    const delivered = Promise.withResolvers<void>();
    io.email.mockImplementationOnce(() => {
      started.resolve();
      return delivered.promise;
    });

    const firstResend = resendPasswordChangeOtpAction(requestId);
    await started.promise;
    try {
      expect(await resendPasswordChangeOtpAction(requestId)).toEqual({ ok: true });
    } finally {
      delivered.resolve();
      await firstResend;
    }
    expect(await firstResend).toEqual({ ok: false, error: "otp_invalid" });
    expect(await changePasswordAction(requestId, lastCode())).toEqual({ ok: true });
  });

  it("only confirms the latest request from two tabs sharing the cookie", async () => {
    const tabA = await request("password-from-tab-a");
    const tabB = await request("password-from-tab-b");
    expect(tabA.code).not.toBe(tabB.code);
    expect(await resendPasswordChangeOtpAction(tabA.requestId)).toEqual({ ok: false, error: "otp_invalid" });
    expect(await changePasswordAction(tabA.requestId, tabA.code)).toEqual({ ok: false, error: "otp_invalid" });
    expect(await changePasswordAction(tabA.requestId, tabB.code)).toEqual({ ok: false, error: "otp_invalid" });
    expect(await changePasswordAction(tabB.requestId, tabA.code)).toEqual({ ok: false, error: "otp_invalid" });
    expect(await changePasswordAction(tabB.requestId, tabB.code)).toEqual({ ok: true });
    expect(await ownerPasswordIs("password-from-tab-a")).toBe(false);
    expect(await ownerPasswordIs("password-from-tab-b")).toBe(true);
  });

  it("allows exactly one of two simultaneous confirmations", async () => {
    const { requestId, code } = await request();
    const outcomes = await Promise.all([
      changePasswordAction(requestId, code),
      changePasswordAction(requestId, code),
    ]);
    expect(outcomes).toContainEqual({ ok: true });
    expect(outcomes).toContainEqual({ ok: false, error: "otp_invalid" });
    expect(await ownerPasswordIs("next-password")).toBe(true);
  });

  it("rolls back the password update if consuming the OTP fails", async () => {
    const { requestId, code } = await request();
    db.exec(`create trigger fail_consumption before delete on password_change_requests
             begin select raise(abort, 'test consumption failure'); end`);
    await expect(changePasswordAction(requestId, code)).rejects.toThrow("test consumption failure");
    expect(await ownerPasswordIs("current-password")).toBe(true);
    db.exec("drop trigger fail_consumption");
    expect(await changePasswordAction(requestId, code)).toEqual({ ok: true });
  });

  it("rejects pending changes authorized with an older password hash and cascades on session removal", async () => {
    const { requestId, code } = await request();
    const pending = db.prepare("select * from password_change_requests").get();
    expect(JSON.stringify(pending)).not.toContain("next-password");
    const newHash = await hashPassword("already-changed");
    await store.updatePasswordHash(owner.user.id, newHash);
    expect(await changePasswordAction(requestId, code)).toEqual({ ok: false, error: "otp_invalid" });
    expect(await resendPasswordChangeOtpAction(requestId)).toEqual({ ok: false, error: "otp_invalid" });
    await store.deleteByTokenHash(hashToken(owner.session.token));
    expect(db.prepare("select count(*) as n from password_change_requests").get()).toEqual({ n: 0 });
    expect(await ownerPasswordIs("already-changed")).toBe(true);
  });

  it("applies the additive migration twice without changing legacy auth data", async () => {
    db.exec("drop table if exists password_change_requests");
    await store.otp.insert({
      id: "legacy-otp", userId: owner.user.id, codeHash: "legacy-hash", attempts: 2,
      createdAt: "2026-11-15T00:00:00.000Z", expiresAt: "2026-11-15T00:10:00.000Z",
    });
    const oldOtp = await store.otp.findCurrent(owner.user.id);
    const oldSession = await store.findByTokenHash(hashToken(owner.session.token));
    const sql = readFileSync(new URL("../../../cloudflare/d1/upgrade-phase10-task5.sql", import.meta.url), "utf8");
    db.exec(sql);
    db.exec(sql);
    expect(await store.findUserById(owner.user.id)).toEqual(owner.user);
    expect(await store.findByTokenHash(hashToken(owner.session.token))).toEqual(oldSession);
    expect(await store.otp.findCurrent(owner.user.id)).toEqual(oldOtp);
    await request();
  });
});
