import { describe, expect, it } from "vitest";

import { D1Client } from "@/lib/cloudflare/d1-client";
import { createTestDb, sqliteTransport } from "@/lib/cloudflare/sqlite-testing";

import { createD1AuthStore } from "./d1-store";
import { createSession, hashToken, revokeSession } from "./session";

// The store runs its real SQL through the real D1Client envelope against the
// real schema in an in-memory SQLite database (same harness as the provider
// tests), so constraints like the token_hash uniqueness and the users FK are
// exercised, not assumed.

function storeWithDb() {
  const db = createTestDb();
  const client = new D1Client(
    { accountId: "test", databaseId: "test", apiToken: "test" },
    sqliteTransport(db),
  );
  return { db, store: createD1AuthStore(client) };
}

async function seedUser(
  store: ReturnType<typeof createD1AuthStore>,
  email = "student@example.com",
) {
  return store.createUser({
    email,
    passwordHash: "stored-hash",
    fullName: "Sinh viên",
  });
}

describe("createD1AuthStore", () => {
  it("links a pending account without preserving its pending password or OTP", async () => {
    const { store } = storeWithDb();
    const user = await seedUser(store);
    const now = new Date().toISOString();
    await store.otp.insert({ id: "pending", userId: user.id, codeHash: "hash", attempts: 0, createdAt: now, expiresAt: now });
    await store.linkVerifiedIdentity({
      id: "identity", userId: user.id, provider: "google", providerSub: "subject", createdAt: now,
    }, "oauth:replacement");
    expect(await store.findUserById(user.id)).toMatchObject({ password_hash: "oauth:replacement", email_verified: 1 });
    expect(await store.otp.findCurrent(user.id)).toBeNull();
    expect(await store.identities.findByProviderSub("google", "subject")).toMatchObject({ userId: user.id });
  });

  it("updates a password with a live reset token and clears its old sessions", async () => {
    const { store } = storeWithDb();
    const user = await seedUser(store);
    const session = await createSession(store, user.id);
    const now = new Date().toISOString();
    await store.resetTokens.insert({
      id: "reset", userId: user.id, tokenHash: "proof", createdAt: now,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    const results = await Promise.all([
      store.applyPasswordReset(user.id, "proof", user.password_hash, "replacement", now),
      store.applyPasswordReset(user.id, "proof", user.password_hash, "other-replacement", now),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await store.resetTokens.findByTokenHash("proof")).toBeNull();
    expect(await store.findByTokenHash(hashToken(session.token))).toBeNull();
    expect(await store.findUserById(user.id)).toMatchObject({
      password_hash: results[0] ? "replacement" : "other-replacement",
      email_verified: 1,
    });
  });

  it("counts parallel OTP failures and allows just one consumer of a live OTP", async () => {
    const { store } = storeWithDb();
    const user = await seedUser(store);
    const now = new Date().toISOString();
    await store.otp.insert({
      id: "otp", userId: user.id, codeHash: "code", attempts: 0, createdAt: now,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    const failures = await Promise.all([
      store.otp.recordFailure("otp", now, 5), store.otp.recordFailure("otp", now, 5),
    ]);
    expect(new Set(failures)).toEqual(new Set([1, 2]));
    const consumed = await Promise.all([
      store.otp.consume("otp", now, 5), store.otp.consume("otp", now, 5),
    ]);
    expect(consumed.filter(Boolean)).toHaveLength(1);
  });
  it("creates and finds a user by normalized email", async () => {
    const { store } = storeWithDb();
    const created = await store.createUser({
      email: "student@example.com",
      passwordHash: "hash",
      fullName: "Minh Anh",
    });

    expect(created.id).toBeTruthy();
    const found = await store.findUserByEmail("student@example.com");
    expect(found).toMatchObject({
      id: created.id,
      email: "student@example.com",
      password_hash: "hash",
      full_name: "Minh Anh",
    });
    expect(await store.findUserByEmail("other@example.com")).toBeNull();
  });

  it("round-trips a session through the SessionStore interface", async () => {
    const { store } = storeWithDb();
    const user = await seedUser(store);

    const created = await createSession(store, user.id);
    const stored = await store.findByTokenHash(hashToken(created.token));
    expect(stored).toMatchObject({ userId: user.id });
    await revokeSession(store, created.token);
    expect(await store.findByTokenHash(hashToken(created.token))).toBeNull();
  });

  it("stores only the token hash — the raw token is nowhere in the row", async () => {
    const { db, store } = storeWithDb();
    const user = await seedUser(store);
    const created = await createSession(store, user.id);

    const row = db
      .prepare("select token_hash from auth_sessions where user_id = ?")
      .get(user.id) as { token_hash: string };
    expect(row.token_hash).toBe(hashToken(created.token));
    expect(row.token_hash).not.toContain(created.token);
  });

  it("deletes expired sessions lazily and leaves live ones alone", async () => {
    const { db, store } = storeWithDb();
    const user = await seedUser(store);
    await createSession(store, user.id, { now: new Date("2026-10-01T00:00:00Z"), ttlMs: 1000 });
    const live = await createSession(store, user.id);

    await store.deleteExpired("2026-10-01T00:00:01Z");

    const count = db
      .prepare("select count(*) as n from auth_sessions")
      .get() as { n: number };
    expect(count.n).toBe(1);
    expect(await store.findByTokenHash(hashToken(live.token))).not.toBeNull();
  });

  it("enforces the schema: orphan sessions and duplicate token hashes are rejected", async () => {
    const { db, store } = storeWithDb();
    const user = await seedUser(store);
    await createSession(store, user.id, { token: "token-one" });

    expect(() =>
      db
        .prepare(
          "insert into auth_sessions (id, user_id, token_hash, created_at, expires_at) values ('s2', 'ghost', 'h2', '2026-10-29T00:00:00Z', '2026-11-29T00:00:00Z')",
        )
        .run(),
    ).toThrowError(/FOREIGN KEY constraint failed/);
    expect(() =>
      db
        .prepare(
          "insert into auth_sessions (id, user_id, token_hash, created_at, expires_at) values ('s3', ?, ?, '2026-10-29T00:00:00Z', '2026-11-29T00:00:00Z')",
        )
        .run(user.id, hashToken("token-one")),
    ).toThrowError(/UNIQUE constraint failed/);
    await expect(store.renew("missing-hash", "2026-12-01T00:00:00Z")).resolves.toBeUndefined();
  });

  it("deleteAllForUser revokes every session of the user (the reset contract)", async () => {
    const { store } = storeWithDb();
    const user = await seedUser(store);
    const a = await createSession(store, user.id, { token: "token-a" });
    await createSession(store, user.id, { token: "token-b" });

    await store.deleteAllForUser(user.id);

    expect(await store.findByTokenHash(hashToken(a.token))).toBeNull();
    expect(await store.findByTokenHash(hashToken("token-b"))).toBeNull();
  });

  it("email_verified starts at 0 and flips through setEmailVerified; the password hash updates in place", async () => {
    const { store } = storeWithDb();
    const user = await seedUser(store, "verify-me@example.com");

    expect(await store.findUserByEmail("verify-me@example.com")).toMatchObject({
      email_verified: 0,
    });
    await store.setEmailVerified(user.id, 1);
    expect(await store.findUserByEmail("verify-me@example.com")).toMatchObject({
      email_verified: 1,
    });

    await store.updatePasswordHash(user.id, "new-scrypt-hash");
    expect(await store.findUserByEmail("verify-me@example.com")).toMatchObject({
      password_hash: "new-scrypt-hash",
    });
    expect(await store.findUserById(user.id)).toMatchObject({ id: user.id, email: "verify-me@example.com" });
    expect(await store.findUserById("ghost")).toBeNull();
  });

  it("round-trips password_resets: hash-only rows, per-user sweep, lazy expiry cleanup", async () => {
    const { db, store } = storeWithDb();
    const user = await seedUser(store);

    await store.resetTokens.insert({
      id: "pr1",
      userId: user.id,
      tokenHash: hashToken("raw-token"),
      createdAt: "2026-10-31T00:00:00Z",
      expiresAt: "2026-10-31T01:00:00Z",
    });
    // Only the hash is stored.
    const row = db.prepare("select token_hash from password_resets").get() as { token_hash: string };
    expect(row.token_hash).toBe(hashToken("raw-token"));
    expect(await store.resetTokens.findByTokenHash(hashToken("raw-token"))).toMatchObject({
      userId: user.id,
    });
    expect(await store.resetTokens.findByTokenHash(hashToken("other"))).toBeNull();

    await store.resetTokens.deleteExpired("2026-10-31T00:59:59Z");
    expect(await store.resetTokens.findByTokenHash(hashToken("raw-token"))).not.toBeNull();
    await store.resetTokens.deleteExpired("2026-10-31T01:00:00Z");
    expect(await store.resetTokens.findByTokenHash(hashToken("raw-token"))).toBeNull();

    // Orphans are impossible (the auth_sessions FK class).
    expect(() =>
      db
        .prepare(
          "insert into password_resets (id, user_id, token_hash, created_at, expires_at) values ('pr2', 'ghost', 'h', '2026-10-31T00:00:00Z', '2026-10-31T01:00:00Z')",
        )
        .run(),
    ).toThrowError(/FOREIGN KEY constraint failed/);
  });

  it("round-trips email_otp: one live row per user (replaced), attempts update, lazy expiry cleanup", async () => {
    const { db, store } = storeWithDb();
    const user = await seedUser(store);

    await store.otp.insert({
      id: "otp1",
      userId: user.id,
      codeHash: hashToken("123456"),
      attempts: 0,
      createdAt: "2026-10-31T00:00:00Z",
      expiresAt: "2026-10-31T00:10:00Z",
    });
    // The DB unique index carries the one-live-row rule: a second insert fails
    // (the core's create deletes the old row first, so this only fires on a bug).
    expect(() =>
      db
        .prepare(
          "insert into email_otp (id, user_id, code_hash, attempts, created_at, expires_at) values ('otp2', ?, 'h', 0, '2026-10-31T00:01:00Z', '2026-10-31T00:11:00Z')",
        )
        .run(user.id),
    ).toThrowError(/UNIQUE constraint failed/);

    expect(await store.otp.findCurrent(user.id)).toMatchObject({ id: "otp1", attempts: 0 });
    expect(await store.otp.recordFailure("otp1", "2000-01-01T00:00:00.000Z", 5)).toBe(1);
    expect(await store.otp.findCurrent(user.id)).toMatchObject({ attempts: 1 });

    await store.otp.deleteExpired("2026-10-31T00:10:00Z");
    expect(await store.otp.findCurrent(user.id)).toBeNull();
  });

  it("round-trips auth_identities: find by provider account, list per user, unique key, cascade", async () => {
    const { db, store } = storeWithDb();
    const user = await seedUser(store);

    await store.identities.insert({
      id: "ai1",
      userId: user.id,
      provider: "google",
      providerSub: "google-sub-1",
      createdAt: "2026-10-31T00:00:00Z",
    });

    expect(await store.identities.findByProviderSub("google", "google-sub-1")).toMatchObject({ userId: user.id });
    expect(await store.identities.findByProviderSub("google", "other")).toBeNull();
    expect(await store.identities.listForUser(user.id)).toHaveLength(1);

    // One identity per provider account (the schema's UNIQUE key, live).
    expect(() =>
      db
        .prepare(
          "insert into auth_identities (id, user_id, provider, provider_sub, created_at) values ('ai2', ?, 'google', 'google-sub-1', '2026-10-31T00:01:00Z')",
        )
        .run(user.id),
    ).toThrowError(/UNIQUE constraint failed/);
    // Orphan identities are impossible (the auth_sessions FK class).
    expect(() =>
      db
        .prepare(
          "insert into auth_identities (id, user_id, provider, provider_sub, created_at) values ('ai3', 'ghost', 'google', 'sub-x', '2026-10-31T00:02:00Z')",
        )
        .run(),
    ).toThrowError(/FOREIGN KEY constraint failed/);

    // A deleted user takes their identities with them.
    db.prepare("delete from users where id = ?").run(user.id);
    expect(await store.identities.listForUser(user.id)).toHaveLength(0);
  });
});
