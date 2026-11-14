import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  RESET_TTL_MS,
  consumeResetToken,
  createResetToken,
  type PasswordResetRecord,
  type PasswordResetStore,
} from "./reset-token";

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function makeStore() {
  const rows = new Map<string, PasswordResetRecord>();
  let sweptAt: string | null = null;
  const store: PasswordResetStore & { sweptAt(): string | null } = {
    async insert(record) {
      rows.set(record.id, record);
    },
    async findByTokenHash(tokenHash) {
      return (
        [...rows.values()].find((record) => record.tokenHash === tokenHash) ?? null
      );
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
      sweptAt = nowIso;
      for (const [id, record] of [...rows]) {
        if (record.expiresAt <= nowIso) rows.delete(id);
      }
    },
    sweptAt: () => sweptAt,
  };
  return { store, rows };
}

const NOW = new Date("2026-10-31T00:00:00Z");

describe("reset-token core", () => {
  it("stores only the SHA-256 hash, keeps the raw token out of the store and applies the 60-minute ttl", async () => {
    const { store, rows } = makeStore();
    const { token, expiresAt } = await createResetToken(store, "u1", { now: NOW });

    expect(token).toBeTruthy();
    expect(rows.size).toBe(1);
    const record = [...rows.values()][0];
    expect(record.userId).toBe("u1");
    expect(record.tokenHash).toBe(sha256(token));
    expect(record.tokenHash).not.toBe(token);
    expect(Date.parse(record.createdAt)).toBe(NOW.getTime());
    expect(Date.parse(expiresAt) - Date.parse(record.createdAt)).toBe(RESET_TTL_MS);
  });

  it("consumes once: success returns the user, deletes the row, revokes all sessions and the second use fails", async () => {
    const { store, rows } = makeStore();
    const revoked: string[] = [];
    const { token } = await createResetToken(store, "u1", { now: NOW });

    const first = await consumeResetToken(
      { resetTokens: store, sessions: { deleteAllForUser: async (userId) => void revoked.push(userId) } },
      token,
      { now: NOW },
    );
    expect(first).toEqual({ userId: "u1" });
    expect(rows.size).toBe(0);
    expect(revoked).toEqual(["u1"]);

    const second = await consumeResetToken(
      { resetTokens: store, sessions: { deleteAllForUser: async () => undefined } },
      token,
      { now: NOW },
    );
    expect(second).toBeNull();
  });

  it("rejects an expired token at exactly expires_at, accepts one millisecond earlier", async () => {
    const { store } = makeStore();
    const { token, expiresAt } = await createResetToken(store, "u1", { now: NOW });

    const atExpiry = await consumeResetToken(
      { resetTokens: store, sessions: { deleteAllForUser: async () => undefined } },
      token,
      { now: new Date(expiresAt) },
    );
    expect(atExpiry).toBeNull();

    const { token: token2 } = await createResetToken(store, "u2", { now: NOW });
    const oneMsEarly = await consumeResetToken(
      { resetTokens: store, sessions: { deleteAllForUser: async () => undefined } },
      token2,
      { now: new Date(Date.parse(expiresAt) - 1) },
    );
    expect(oneMsEarly).toEqual({ userId: "u2" });
  });

  it("an unknown token answers null without revoking anything", async () => {
    const { store } = makeStore();
    let revocations = 0;
    const result = await consumeResetToken(
      { resetTokens: store, sessions: { deleteAllForUser: async () => void revocations++ } },
      "not-a-real-token",
    );
    expect(result).toBeNull();
    expect(revocations).toBe(0);
  });

  it("a successful consume invalidates the user's other pending reset tokens", async () => {
    const { store, rows } = makeStore();
    const { token: token1 } = await createResetToken(store, "u1", { now: NOW });
    await createResetToken(store, "u1", { now: NOW });
    expect(rows.size).toBe(2);

    await consumeResetToken(
      { resetTokens: store, sessions: { deleteAllForUser: async () => undefined } },
      token1,
      { now: NOW },
    );
    expect(rows.size).toBe(0);
  });

  it("create sweeps expired rows first (the lazy cleanup the session core uses)", async () => {
    const { store, rows } = makeStore();
    await createResetToken(store, "u1", { now: NOW });
    expect(await store.sweptAt()).toBe(NOW.toISOString());

    // Force the live row expired, then create anew: the sweep must drop it.
    const live = [...rows.values()][0];
    live.expiresAt = NOW.toISOString();
    const later = new Date(NOW.getTime() + 1);

    await createResetToken(store, "u2", { now: later });
    expect(await store.sweptAt()).toBe(later.toISOString());
    expect([...rows.values()].map((r) => r.userId)).toEqual(["u2"]);
  });
});
