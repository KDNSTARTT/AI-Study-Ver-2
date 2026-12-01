import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  OTP_MAX_ATTEMPTS,
  OTP_TTL_MS,
  createOtp,
  verifyOtp,
  type EmailOtpRecord,
  type EmailOtpStore,
} from "./otp";

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function makeStore() {
  const rows = new Map<string, EmailOtpRecord>();
  const store: EmailOtpStore = {
    async insert(record) {
      rows.set(record.id, record);
    },
    async findCurrent(userId) {
      return [...rows.values()].find((record) => record.userId === userId) ?? null;
    },
    async deleteById(id) {
      rows.delete(id);
    },
    async deleteAllForUser(userId) {
      for (const [id, record] of [...rows]) {
        if (record.userId === userId) rows.delete(id);
      }
    },
    async deleteExpired(nowIso) {
      for (const [id, record] of [...rows]) {
        if (record.expiresAt <= nowIso) rows.delete(id);
      }
    },
    async recordFailure(id, now, maximum) {
      const record = rows.get(id);
      if (!record || record.expiresAt <= now || record.attempts >= maximum) return null;
      return ++record.attempts;
    },
    async consume(id, now, maximum) {
      const record = rows.get(id);
      return Boolean(record && record.expiresAt > now && record.attempts < maximum && rows.delete(id));
    },
  };
  return { store, rows };
}

const NOW = new Date("2026-10-31T00:00:00Z");

describe("otp core", () => {
  it("creates a 6-digit code, stores only its hash and replaces any previous row", async () => {
    const { store, rows } = makeStore();
    const first = await createOtp(store, "u1", { now: NOW, code: "000123" });
    expect(first.code).toBe("000123");
    expect(first.code).toMatch(/^\d{6}$/);
    expect(rows.size).toBe(1);
    const record = [...rows.values()][0];
    expect(record.codeHash).toBe(sha256("000123"));
    expect(record.codeHash).not.toContain("000123");
    expect(record.attempts).toBe(0);
    expect(Date.parse(record.expiresAt) - Date.parse(record.createdAt)).toBe(OTP_TTL_MS);

    // A new send replaces the old row (the DB unique index enforces it live).
    await createOtp(store, "u1", { now: NOW, code: "000456" });
    expect(rows.size).toBe(1);
    expect([...rows.values()][0].codeHash).toBe(sha256("000456"));
  });

  it("generates a zero-padded 6-digit code when not given one", async () => {
    const { store } = makeStore();
    const { code } = await createOtp(store, "u1", { now: NOW });
    expect(code).toMatch(/^\d{6}$/);
  });

  it("verifies once: the row is deleted after success and cannot verify again", async () => {
    const { store, rows } = makeStore();
    await createOtp(store, "u1", { now: NOW, code: "123456" });

    const good = await verifyOtp(store, "u1", "123456", { now: NOW });
    expect(good).toEqual({ ok: true, userId: "u1" });
    expect(rows.size).toBe(0);

    const again = await verifyOtp(store, "u1", "123456", { now: NOW });
    expect(again).toEqual({ ok: false, reason: "missing" });
  });

  it("counts wrong attempts: the 5th failure locks and deletes the row", async () => {
    const { store, rows } = makeStore();
    await createOtp(store, "u1", { now: NOW, code: "123456" });

    for (let attempt = 1; attempt <= OTP_MAX_ATTEMPTS; attempt++) {
      const result = await verifyOtp(store, "u1", "000000", { now: NOW });
      if (attempt < OTP_MAX_ATTEMPTS) {
        expect(result).toEqual({ ok: false, reason: "invalid" });
      } else {
        expect(result).toEqual({ ok: false, reason: "locked" });
      }
    }
    expect(rows.size).toBe(0);
    // A locked (deleted) row answers missing afterwards.
    expect(await verifyOtp(store, "u1", "123456", { now: NOW })).toEqual({
      ok: false,
      reason: "missing",
    });
  });

  it("after 4 failures the correct code still verifies (attempts only count failures)", async () => {
    const { store } = makeStore();
    await createOtp(store, "u1", { now: NOW, code: "123456" });

    for (let attempt = 1; attempt <= OTP_MAX_ATTEMPTS - 1; attempt++) {
      await verifyOtp(store, "u1", "000000", { now: NOW });
    }
    expect(await verifyOtp(store, "u1", "123456", { now: NOW })).toEqual({
      ok: true,
      userId: "u1",
    });
  });

  it("expires at exactly expires_at (row deleted); verifies one millisecond earlier", async () => {
    const { store, rows } = makeStore();
    const { expiresAt } = await createOtp(store, "u1", { now: NOW, code: "123456" });

    const expired = await verifyOtp(store, "u1", "123456", { now: new Date(expiresAt) });
    expect(expired).toEqual({ ok: false, reason: "expired" });
    expect(rows.size).toBe(0);

    await createOtp(store, "u1", { now: NOW, code: "654321" });
    const early = await verifyOtp(store, "u1", "654321", {
      now: new Date(Date.parse(expiresAt) - 1),
    });
    expect(early).toEqual({ ok: true, userId: "u1" });
  });

  it("answers missing when the user has no live row", async () => {
    const { store } = makeStore();
    expect(await verifyOtp(store, "u1", "123456", { now: NOW })).toEqual({
      ok: false,
      reason: "missing",
    });
  });
});
