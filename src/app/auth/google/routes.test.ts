import { beforeEach, describe, expect, it, vi } from "vitest";

// Route-handler tests for the hand-rolled Google OAuth flow. The Google core
// stays real except the two network calls (exchanged code, userinfo), which
// are mocked and asserted: state is checked before any network call, the PKCE
// verifier cookie is what reaches the token endpoint, and the account
// find-or-create never leaks which emails exist (every failure is the same
// generic redirect).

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

const storeState = vi.hoisted(() => ({
  users: [] as {
    id: string;
    email: string;
    password_hash: string;
    full_name: string;
    email_verified: number;
  }[],
  sessions: new Map<string, { id: string; userId: string }>(),
  identities: [] as { id: string; userId: string; provider: string; providerSub: string; createdAt: string }[],
  nextId: 1,
}));

const googleCalls = vi.hoisted(() => ({
  exchange: [] as { code: string; verifier: string }[],
  userinfo: [] as { accessToken: string }[],
  exchangeResult: "at-1" as string | Error,
  userinfoResult: { sub: "sub-1", email: "newgoogle@example.com", emailVerified: true, name: "Minh Google" } as
    | { sub: string; email: string; emailVerified: boolean; name: string | null }
    | Error,
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: jar.get,
    set: jar.set,
    delete: jar.delete,
  })),
}));

vi.mock("@/lib/cloudflare/config", () => ({
  d1Env: () => ({ accountId: "acct", databaseId: "db", apiToken: "tok" }),
}));

vi.mock("@/lib/auth/google", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/google")>();
  return {
    ...actual,
    exchangeGoogleCode: async (input: { code: string; verifier: string }) => {
      googleCalls.exchange.push({ code: input.code, verifier: input.verifier });
      if (googleCalls.exchangeResult instanceof Error) throw googleCalls.exchangeResult;
      return { accessToken: googleCalls.exchangeResult };
    },
    fetchGoogleUserInfo: async (input: { accessToken: string }) => {
      googleCalls.userinfo.push({ accessToken: input.accessToken });
      if (googleCalls.userinfoResult instanceof Error) throw googleCalls.userinfoResult;
      return googleCalls.userinfoResult;
    },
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
    async createUser(input: { email: string; passwordHash: string; fullName: string; emailVerified?: number }) {
      const user = {
        id: `u-${storeState.nextId++}`,
        email: input.email,
        password_hash: input.passwordHash,
        full_name: input.fullName,
        email_verified: input.emailVerified ?? 0,
      };
      storeState.users.push(user);
      return user;
    },
    async setEmailVerified(userId: string, verified: number) {
      const user = storeState.users.find((u) => u.id === userId);
      if (user) user.email_verified = verified;
    },
    async linkVerifiedIdentity(identity: (typeof storeState.identities)[number], replacement: string) {
      const user = storeState.users.find((entry) => entry.id === identity.userId);
      if (user?.email_verified === 0) {
        user.password_hash = replacement;
        user.email_verified = 1;
      }
      storeState.identities.push(identity);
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
    async deleteByTokenHash() {},
    async deleteExpired() {},
    async deleteAllForUser() {},
    resetTokens: {
      async insert() {},
      async findByTokenHash() {
        return null;
      },
      async deleteById() {},
      async deleteAllForUser() {},
      async deleteExpired() {},
    },
    otp: {
      async insert() {},
      async findCurrent() {
        return null;
      },
      async deleteById() {},
      async deleteAllForUser() {},
      async deleteExpired() {},
      async setAttempts() {},
    },
    identities: {
      async findByProviderSub(provider: string, providerSub: string) {
        return (
          storeState.identities.find((i) => i.provider === provider && i.providerSub === providerSub) ?? null
        );
      },
      async listForUser(userId: string) {
        return storeState.identities.filter((i) => i.userId === userId);
      },
      async insert(record: { id: string; userId: string; provider: string; providerSub: string; createdAt: string }) {
        storeState.identities.push({ ...record });
      },
    },
  }),
}));

import { NextRequest } from "next/server";

import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { GET as startHandler } from "./start/route";
import { GET as callbackHandler } from "./callback/route";

const STATE_COOKIE = "google_oauth_state";
const VERIFIER_COOKIE = "google_oauth_verifier";

function makeRequest(path: string): NextRequest {
  return new NextRequest(`http://localhost:3000${path}`);
}

function locationOf(response: Response): string {
  return response.headers.get("location") ?? "";
}

beforeEach(() => {
  jar.reset();
  storeState.users.length = 0;
  storeState.sessions.clear();
  storeState.identities.length = 0;
  storeState.nextId = 1;
  googleCalls.exchange.length = 0;
  googleCalls.userinfo.length = 0;
  googleCalls.exchangeResult = "at-1";
  googleCalls.userinfoResult = {
    sub: "sub-1",
    email: "newgoogle@example.com",
    emailVerified: true,
    name: "Minh Google",
  };
  vi.stubEnv("GOOGLE_CLIENT_ID", "client-id");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "client-secret");
});

describe("GET /auth/google/start", () => {
  it("redirects to Google with the state + PKCE challenge and parks both cookies", async () => {
    const response = await startHandler(makeRequest("/auth/google/start"));

    expect(response.status).toBe(307);
    const target = new URL(locationOf(response));
    expect(target.origin + target.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(target.searchParams.get("client_id")).toBe("client-id");
    const state = target.searchParams.get("state");
    const challenge = target.searchParams.get("code_challenge");
    expect(state).toBeTruthy();
    expect(challenge).toBeTruthy();
    expect(target.searchParams.get("code_challenge_method")).toBe("S256");

    expect(jar.entries.get(STATE_COOKIE)?.value).toBe(state);
    expect(jar.entries.get(VERIFIER_COOKIE)?.value).toBeTruthy();
    expect(jar.entries.get(STATE_COOKIE)?.options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/" });
  });

  it("redirects back to sign-in with the generic error when Google is not configured", async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "");

    const response = await startHandler(makeRequest("/auth/google/start"));

    expect(locationOf(response)).toContain("/sign-in?error=google_failed");
    expect(jar.entries.size).toBe(0);
  });
});

describe("GET /auth/google/callback", () => {
  it("rejects a state mismatch before any network call and clears the cookies", async () => {
    jar.entries.set(STATE_COOKIE, { value: "expected-state" });
    jar.entries.set(VERIFIER_COOKIE, { value: "verifier" });

    const response = await callbackHandler(makeRequest("/auth/google/callback?code=c&state=evil-state"));

    expect(locationOf(response)).toContain("/sign-in?error=google_failed");
    expect(googleCalls.exchange).toHaveLength(0);
    expect(jar.entries.has(STATE_COOKIE)).toBe(false);
    expect(jar.entries.has(VERIFIER_COOKIE)).toBe(false);
  });

  it("rejects a missing code the same way", async () => {
    jar.entries.set(STATE_COOKIE, { value: "s" });
    jar.entries.set(VERIFIER_COOKIE, { value: "v" });

    const response = await callbackHandler(makeRequest("/auth/google/callback?state=s"));

    expect(locationOf(response)).toContain("/sign-in?error=google_failed");
    expect(googleCalls.exchange).toHaveLength(0);
  });

  it("creates a Google-only user with an unknowable password sentinel, an identity row and a session", async () => {
    jar.entries.set(STATE_COOKIE, { value: "s" });
    jar.entries.set(VERIFIER_COOKIE, { value: "the-verifier" });

    const response = await callbackHandler(makeRequest("/auth/google/callback?code=the-code&state=s"));

    expect(response.status).toBe(307);
    expect(locationOf(response)).toBe("http://localhost:3000/");
    // PKCE: the cookie's verifier reached the token endpoint.
    expect(googleCalls.exchange).toEqual([{ code: "the-code", verifier: "the-verifier" }]);
    expect(googleCalls.userinfo).toEqual([{ accessToken: "at-1" }]);

    const user = storeState.users[0];
    expect(user).toMatchObject({
      email: "newgoogle@example.com",
      email_verified: 1,
      full_name: "Minh Google",
    });
    // Non-scrypt sentinel: verify always fails, /account shows the Google hint.
    expect(user.password_hash.startsWith("oauth:")).toBe(true);
    expect(user.password_hash).not.toContain("scrypt$");

    expect(storeState.identities).toEqual([
      expect.objectContaining({ userId: user.id, provider: "google", providerSub: "sub-1" }),
    ]);

    const cookie = jar.entries.get(SESSION_COOKIE_NAME);
    expect(cookie).toBeDefined();
    expect(storeState.sessions.size).toBe(1);
    // One-use cookies are cleared after the callback.
    expect(jar.entries.has(STATE_COOKIE)).toBe(false);
    expect(jar.entries.has(VERIFIER_COOKIE)).toBe(false);
  });

  it("links an existing password account by verified email instead of creating a second user", async () => {
    storeState.users.push({
      id: "u-existing",
      email: "existing@example.com",
      password_hash: "scrypt$aa$bb",
      full_name: "Tester",
      email_verified: 1,
    });
    googleCalls.userinfoResult = { sub: "sub-2", email: "Existing@Example.com", emailVerified: true, name: "Tester" };
    jar.entries.set(STATE_COOKIE, { value: "s" });
    jar.entries.set(VERIFIER_COOKIE, { value: "v" });

    const response = await callbackHandler(makeRequest("/auth/google/callback?code=c&state=s"));

    expect(locationOf(response)).toBe("http://localhost:3000/");
    expect(storeState.users).toHaveLength(1);
    expect(storeState.identities).toEqual([
      expect.objectContaining({ userId: "u-existing", provider: "google", providerSub: "sub-2" }),
    ]);
    expect(jar.entries.has(SESSION_COOKIE_NAME)).toBe(true);
  });

  it("clears the pending password when Google verifies an existing registration", async () => {
    storeState.users.push({
      id: "u-unverified",
      email: "unverified@example.com",
      password_hash: "scrypt$aa$bb",
      full_name: "Tester",
      email_verified: 0,
    });
    googleCalls.userinfoResult = { sub: "sub-3", email: "unverified@example.com", emailVerified: true, name: "Tester" };
    jar.entries.set(STATE_COOKIE, { value: "s" });
    jar.entries.set(VERIFIER_COOKIE, { value: "v" });

    const response = await callbackHandler(makeRequest("/auth/google/callback?code=c&state=s"));

    expect(locationOf(response)).toBe("http://localhost:3000/");
    expect(storeState.users).toHaveLength(1);
    expect(storeState.users[0].email_verified).toBe(1);
    expect(storeState.users[0].password_hash).toMatch(/^oauth:/);
    expect(storeState.identities).toHaveLength(1);
  });

  it("signs straight in when the identity already exists", async () => {
    storeState.users.push({
      id: "u-linked",
      email: "linked@example.com",
      password_hash: "oauth:deadbeef",
      full_name: "Linked",
      email_verified: 1,
    });
    storeState.identities.push({
      id: "ai-1",
      userId: "u-linked",
      provider: "google",
      providerSub: "sub-9",
      createdAt: "2026-10-31T00:00:00Z",
    });
    googleCalls.userinfoResult = { sub: "sub-9", email: "linked@example.com", emailVerified: true, name: "Linked" };
    jar.entries.set(STATE_COOKIE, { value: "s" });
    jar.entries.set(VERIFIER_COOKIE, { value: "v" });

    const response = await callbackHandler(makeRequest("/auth/google/callback?code=c&state=s"));

    expect(locationOf(response)).toBe("http://localhost:3000/");
    expect(storeState.users).toHaveLength(1);
    expect(storeState.identities).toHaveLength(1);
    expect(jar.entries.has(SESSION_COOKIE_NAME)).toBe(true);
  });

  it("refuses an unverified Google email without writing anything", async () => {
    googleCalls.userinfoResult = { sub: "sub-1", email: "unverified@example.com", emailVerified: false, name: "X" };
    jar.entries.set(STATE_COOKIE, { value: "s" });
    jar.entries.set(VERIFIER_COOKIE, { value: "v" });

    const response = await callbackHandler(makeRequest("/auth/google/callback?code=c&state=s"));

    expect(locationOf(response)).toContain("/sign-in?error=google_failed");
    expect(storeState.users).toHaveLength(0);
    expect(storeState.identities).toHaveLength(0);
    expect(jar.entries.has(SESSION_COOKIE_NAME)).toBe(false);
  });

  it("surfaces an exchange failure as the generic redirect", async () => {
    googleCalls.exchangeResult = new Error("rejected upstream");
    jar.entries.set(STATE_COOKIE, { value: "s" });
    jar.entries.set(VERIFIER_COOKIE, { value: "v" });

    const response = await callbackHandler(makeRequest("/auth/google/callback?code=c&state=s"));

    expect(locationOf(response)).toContain("/sign-in?error=google_failed");
    expect(storeState.users).toHaveLength(0);
    expect(jar.entries.has(SESSION_COOKIE_NAME)).toBe(false);
  });
});
