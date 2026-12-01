// Email OTP core (phase 9a sign-up verification). Same shape as the session
// and reset cores: pure logic over an injected async store, in-memory store
// for tests, D1 store in phase 9a Task 4. A 6-digit code cannot carry the
// entropy of a 32-byte token, so the model is hash-only storage + 10-minute
// expiry + at most 5 attempts + one live row per user (a new send replaces
// the old; the D1 unique index enforces that at the database level).

import { randomInt, randomUUID } from "node:crypto";

import { hashToken } from "./session";

export const OTP_TTL_MS = 10 * 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_LENGTH = 6;

export function generateOtpCode(): string {
  return String(randomInt(0, 10 ** OTP_LENGTH)).padStart(OTP_LENGTH, "0");
}

export interface EmailOtpRecord {
  id: string;
  userId: string;
  codeHash: string;
  attempts: number;
  createdAt: string;
  expiresAt: string;
}

export interface EmailOtpStore {
  insert(record: EmailOtpRecord): Promise<void>;
  findCurrent(userId: string): Promise<EmailOtpRecord | null>;
  deleteById(id: string): Promise<void>;
  /** A new send replaces the old row. */
  deleteAllForUser(userId: string): Promise<void>;
  deleteExpired(nowIso: string): Promise<void>;
  recordFailure(id: string, now: string, maximum: number): Promise<number | null>;
  consume(id: string, now: string, maximum: number): Promise<boolean>;
}

export interface CreateOtpOptions {
  now?: Date;
  ttlMs?: number;
  /** Test seam: the real generator is a random 6-digit number, zero-padded. */
  code?: string;
}

export async function createOtp(
  store: EmailOtpStore,
  userId: string,
  options?: CreateOtpOptions,
): Promise<{ code: string; expiresAt: string }> {
  const now = options?.now ?? new Date();
  const ttlMs = options?.ttlMs ?? OTP_TTL_MS;
  await store.deleteExpired(now.toISOString());
  await store.deleteAllForUser(userId);

  const code = options?.code ?? generateOtpCode();
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + ttlMs).toISOString();
  await store.insert({
    id: randomUUID(),
    userId,
    codeHash: hashToken(code),
    attempts: 0,
    createdAt,
    expiresAt,
  });
  return { code, expiresAt };
}

export type OtpVerifyResult =
  | { ok: true; userId: string }
  | { ok: false; reason: "missing" | "expired" | "locked" | "invalid" };

export async function verifyOtp(
  store: EmailOtpStore,
  userId: string,
  code: string,
  options?: { now?: Date },
): Promise<OtpVerifyResult> {
  const now = (options?.now ?? new Date()).toISOString();
  const record = await store.findCurrent(userId);
  if (!record) return { ok: false, reason: "missing" };

  if (record.expiresAt <= now) {
    await store.deleteById(record.id);
    return { ok: false, reason: "expired" };
  }

  if (record.codeHash !== hashToken(code)) {
    const attempts = await store.recordFailure(record.id, now, OTP_MAX_ATTEMPTS);
    if (attempts === null) return { ok: false, reason: "missing" };
    if (attempts >= OTP_MAX_ATTEMPTS) {
      await store.deleteById(record.id);
      return { ok: false, reason: "locked" };
    }
    return { ok: false, reason: "invalid" };
  }

  // Single-use: the row dies on success (a reused code answers "missing").
  if (!(await store.consume(record.id, now, OTP_MAX_ATTEMPTS))) {
    return { ok: false, reason: "missing" };
  }
  return { ok: true, userId: record.userId };
}
