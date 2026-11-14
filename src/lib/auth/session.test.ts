import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createSession,
  hashToken,
  revokeSession,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  type SessionRecord,
  type SessionStore,
} from "./session";

const NOW = new Date("2026-10-29T12:00:00.000Z");

function memoryStore() {
  const records = new Map<string, SessionRecord>();
  const expiredCalls: string[] = [];
  const store: SessionStore = {
    async findByTokenHash(tokenHash) {
      return records.get(tokenHash) ?? null;
    },
    async insert(record) {
      records.set(record.tokenHash, { ...record });
    },
    async renew(tokenHash, expiresAt) {
      const record = records.get(tokenHash);
      if (record) record.expiresAt = expiresAt;
    },
    async deleteByTokenHash(tokenHash) {
      records.delete(tokenHash);
    },
    async deleteExpired(nowIso) {
      expiredCalls.push(nowIso);
      for (const [tokenHash, record] of records) {
        if (new Date(record.expiresAt).getTime() <= new Date(nowIso).getTime()) {
          records.delete(tokenHash);
        }
      }
    },
    async deleteAllForUser(userId) {
      for (const [tokenHash, record] of records) {
        if (record.userId === userId) records.delete(tokenHash);
      }
    },
  };
  return { store, records, expiredCalls };
}

describe("createSession", () => {
  it("stores only the hash of the returned token", async () => {
    const { store, records } = memoryStore();
    const created = await createSession(store, "u1", { now: NOW, token: "raw-token" });

    expect(created.token).toBe("raw-token");
    expect(records.size).toBe(1);
    const [record] = [...records.values()];
    expect(record.tokenHash).toBe(hashToken("raw-token"));
    expect(record.tokenHash).not.toContain("raw-token");
    expect(record.userId).toBe("u1");
    expect(record.createdAt).toBe("2026-10-29T12:00:00.000Z");
  });

  it("expires the session one TTL later", async () => {
    const { store } = memoryStore();
    const created = await createSession(store, "u1", { now: NOW });

    expect(created.expiresAt).toBe(new Date(NOW.getTime() + SESSION_TTL_MS).toISOString());
  });

  it("without an injected token, the returned token is the one that validates", async () => {
    const { store } = memoryStore();
    const created = await createSession(store, "u1", { now: NOW });

    const record = await store.findByTokenHash(hashToken(created.token));
    expect(record).not.toBeNull();
    expect(record?.userId).toBe("u1");
  });

  it("prunes expired rows lazily at creation", async () => {
    const { store, expiredCalls } = memoryStore();
    await createSession(store, "u1", { now: NOW });

    expect(expiredCalls).toEqual(["2026-10-29T12:00:00.000Z"]);
  });
});

describe("revokeSession", () => {
  it("invalidates a live token", async () => {
    const { store } = memoryStore();
    const created = await createSession(store, "u1", { now: NOW });

    await revokeSession(store, created.token);

    expect(await store.findByTokenHash(hashToken(created.token))).toBeNull();
  });

  it("ignores a missing token", async () => {
    const { store } = memoryStore();
    await expect(revokeSession(store, undefined)).resolves.toBeUndefined();
  });
});

describe("constants", () => {
  it("keeps the cookie name and a 30-day TTL", () => {
    expect(SESSION_COOKIE_NAME).toBe("ai_study_session");
    expect(SESSION_TTL_MS).toBe(30 * 24 * 60 * 60 * 1000);
  });

  it("hashes tokens as sha256 hex (256-bit token space)", () => {
    expect(hashToken("abc")).toBe(createHash("sha256").update("abc").digest("hex"));
  });
});
