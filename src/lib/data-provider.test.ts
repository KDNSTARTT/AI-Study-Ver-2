// Factory matrix: env decides which provider the whole app reads from. The
// D1 probe runs on the RAW process.env before d1Env() is ever called —
// d1Env() throws in production whenever the D1 vars are missing, so probing
// D1 presence with it would crash a mock-mode production deploy before any
// provider is selected (Task 1 audit note). The display-name chain here
// ports the handle_new_user trigger (Task 3 audit note).
import { afterEach, describe, expect, it, vi } from "vitest";

import { D1Client } from "./cloudflare/d1-client";
import { createTestDb, sqliteTransport } from "./cloudflare/sqlite-testing";
import { hashToken, SESSION_COOKIE_NAME } from "./auth/session";
import {
  createD1SessionUserResolver,
  displayNameFromAuthUser,
  getDataProvider,
  NotSignedInError,
  selectProviderKind,
} from "./data-provider";
import { mockDataProvider } from "./mock/data";

const NO_VARS = {
  CLOUDFLARE_ACCOUNT_ID: "",
  CLOUDFLARE_D1_DATABASE_ID: "",
  CLOUDFLARE_D1_API_TOKEN: "",
};

const D1_VARS = {
  CLOUDFLARE_ACCOUNT_ID: "account",
  CLOUDFLARE_D1_DATABASE_ID: "database",
  CLOUDFLARE_D1_API_TOKEN: "token",
};

const jar = vi.hoisted(() => {
  const values = new Map<string, string>();
  return {
    values,
    get(name: string) {
      const value = values.get(name);
      return value === undefined ? undefined : { name, value };
    },
  };
});

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: jar.get })),
}));

function stubEnv(vars: Record<string, string>) {
  for (const [key, value] of Object.entries(vars)) vi.stubEnv(key, value);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("selectProviderKind", () => {
  it("selects d1 only when all three D1 vars are present", () => {
    stubEnv({ ...NO_VARS, ...D1_VARS });
    expect(selectProviderKind()).toBe("d1");

    stubEnv({ ...NO_VARS, CLOUDFLARE_ACCOUNT_ID: "account", CLOUDFLARE_D1_DATABASE_ID: "db" });
    expect(selectProviderKind()).toBe("mock"); // partial D1 vars never select D1
  });

  it("selects mock when nothing is configured", () => {
    stubEnv(NO_VARS);
    expect(selectProviderKind()).toBe("mock");
  });
});

describe("getDataProvider", () => {
  it("returns the mock provider when nothing is configured (dev byte-identical)", () => {
    stubEnv(NO_VARS);
    expect(getDataProvider()).toBe(mockDataProvider);
  });

  it("builds the D1 provider in dev with only the D1 vars (auth is self-built since Task 4)", () => {
    stubEnv({ ...NO_VARS, ...D1_VARS });
    expect(getDataProvider()).not.toBe(mockDataProvider);
  });

  it("never crashes a production deploy without the D1 vars (the d1Env-probe regression)", () => {
    stubEnv({ ...NO_VARS, NODE_ENV: "production" });
    expect(selectProviderKind()).toBe("mock");
    expect(getDataProvider()).toBe(mockDataProvider);
  });

  it("builds the D1 provider in production with only the D1 vars", () => {
    stubEnv({ ...NO_VARS, ...D1_VARS, NODE_ENV: "production" });
    expect(() => getDataProvider()).not.toThrow();
    expect(getDataProvider()).not.toBe(mockDataProvider);
  });
});

describe("displayNameFromAuthUser (handle_new_user chain)", () => {
  it("prefers full_name, then name, then the email prefix, then 'student'", () => {
    expect(displayNameFromAuthUser({ full_name: "Phạm Toàn" }, "x@y.z")).toBe("Phạm Toàn");
    expect(displayNameFromAuthUser({ name: "Toàn" }, "x@y.z")).toBe("Toàn");
    expect(displayNameFromAuthUser({}, "toan8624@gmail.com")).toBe("toan8624");
    expect(displayNameFromAuthUser({}, null)).toBe("student");
  });

  it("skips a JSON null or non-string metadata value like the SQL ->> NULL", () => {
    expect(displayNameFromAuthUser({ full_name: null, name: 5 }, "x@y.z")).toBe("x");
    expect(displayNameFromAuthUser(null, null)).toBe("student");
  });
});

describe("createD1SessionUserResolver (the session join)", () => {
  const NOW = new Date("2026-10-30T12:00:00.000Z");
  const DAY = 24 * 60 * 60 * 1000;

  function resolverWithDb(token: string | undefined, expiresAt: string) {
    const db = createTestDb();
    db.prepare(
      "insert into users (id, email, password_hash, full_name, created_at) values (?, ?, ?, ?, ?)",
    ).run("u1", "student@example.com", "hash", "Sinh viên A", "2026-10-01T00:00:00.000Z");
    db.prepare(
      "insert into auth_sessions (id, user_id, token_hash, created_at, expires_at) values ('s1', 'u1', ?, ?, ?)",
    ).run(hashToken("raw-token"), "2026-10-01T00:00:00.000Z", expiresAt);
    const client = new D1Client(
      { accountId: "t", databaseId: "t", apiToken: "t" },
      sqliteTransport(db),
    );
    jar.values.clear();
    if (token !== undefined) jar.values.set(SESSION_COOKIE_NAME, token);
    return { db, resolve: createD1SessionUserResolver(client, () => NOW) };
  }

  it("throws NotSignedInError without touching the store when no cookie is present", async () => {
    const { db, resolve } = resolverWithDb(undefined, new Date(NOW.getTime() + 20 * DAY).toISOString());

    await expect(resolve()).rejects.toBeInstanceOf(NotSignedInError);
    const sessions = db.prepare("select count(*) as n from auth_sessions").get() as { n: number };
    expect(sessions.n).toBe(1);
  });

  it("resolves the user from a live session (expiry strictly greater than now)", async () => {
    // 20 days left: more than half the TTL, so the row must NOT be renewed.
    const { db, resolve } = resolverWithDb("raw-token", new Date(NOW.getTime() + 20 * DAY).toISOString());

    await expect(resolve()).resolves.toEqual({ userId: "u1", displayName: "Sinh viên A" });
    const row = db.prepare("select expires_at from auth_sessions where id = 's1'").get() as {
      expires_at: string;
    };
    expect(row.expires_at).toBe(new Date(NOW.getTime() + 20 * DAY).toISOString());
  });

  it("treats an already-expired session as signed out", async () => {
    const { resolve } = resolverWithDb("raw-token", new Date(NOW.getTime() - DAY).toISOString());

    await expect(resolve()).rejects.toBeInstanceOf(NotSignedInError);
  });

  it("treats the exact expiry instant as expired (strict > in the SQL)", async () => {
    const { resolve } = resolverWithDb("raw-token", NOW.toISOString());

    await expect(resolve()).rejects.toBeInstanceOf(NotSignedInError);
  });

  it("rejects an unknown token hash", async () => {
    const { resolve } = resolverWithDb("forged-token", new Date(NOW.getTime() + 20 * DAY).toISOString());

    await expect(resolve()).rejects.toBeInstanceOf(NotSignedInError);
  });

  it("renews the DB row once less than half the TTL remains", async () => {
    // 5 days left: below the half-life line, so the row slides to now + TTL.
    const { db, resolve } = resolverWithDb("raw-token", new Date(NOW.getTime() + 5 * DAY).toISOString());

    await expect(resolve()).resolves.toEqual({ userId: "u1", displayName: "Sinh viên A" });
    const row = db.prepare("select expires_at from auth_sessions where id = 's1'").get() as {
      expires_at: string;
    };
    expect(row.expires_at).toBe(new Date(NOW.getTime() + 30 * DAY).toISOString());
  });

  it("falls back to 'student' when full_name was stored blank", async () => {
    const db = createTestDb();
    db.prepare(
      "insert into users (id, email, password_hash, full_name, created_at) values ('u1', 'blank@example.com', 'hash', '', '2026-10-01T00:00:00.000Z')",
    ).run();
    db.prepare(
      "insert into auth_sessions (id, user_id, token_hash, created_at, expires_at) values ('s1', 'u1', ?, '2026-10-01T00:00:00.000Z', ?)",
    ).run(hashToken("raw-token"), new Date(NOW.getTime() + 20 * DAY).toISOString());
    const client = new D1Client(
      { accountId: "t", databaseId: "t", apiToken: "t" },
      sqliteTransport(db),
    );
    jar.values.clear();
    jar.values.set(SESSION_COOKIE_NAME, "raw-token");

    await expect(createD1SessionUserResolver(client, () => NOW)()).resolves.toEqual({
      userId: "u1",
      displayName: "student",
    });
  });
});
