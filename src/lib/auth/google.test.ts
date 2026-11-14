import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  GOOGLE_AUTH_ENDPOINT,
  GoogleOAuthError,
  buildGoogleAuthUrl,
  exchangeGoogleCode,
  fetchGoogleUserInfo,
  generatePkcePair,
  generateState,
} from "./google";

const CONFIG = {
  clientId: "client-id",
  clientSecret: "client-secret",
  redirectUri: "http://localhost:3000/auth/google/callback",
};

describe("google oauth core", () => {
  it("generates a state and a PKCE pair whose challenge is the hashed verifier", () => {
    const state = generateState();
    expect(state).toMatch(/^[A-Za-z0-9_-]{43,}$/);

    const { verifier, challenge } = generatePkcePair();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43,}$/);
    const expected = createHash("sha256").update(verifier).digest("base64url");
    expect(challenge).toBe(expected);
  });

  it("builds the auth url with every required parameter", () => {
    const url = new URL(
      buildGoogleAuthUrl({ clientId: CONFIG.clientId, redirectUri: CONFIG.redirectUri, state: "st", challenge: "ch" }),
    );
    expect(url.origin + url.pathname).toBe(GOOGLE_AUTH_ENDPOINT);
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("client_id")).toBe("client-id");
    expect(url.searchParams.get("redirect_uri")).toBe(CONFIG.redirectUri);
    expect(url.searchParams.get("state")).toBe("st");
    expect(url.searchParams.get("code_challenge")).toBe("ch");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("scope")).toBe("openid email profile");
  });

  it("exchanges the code with the PKCE verifier over the form-encoded token endpoint", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return { ok: true, status: 200, json: async () => ({ access_token: "at-1" }) } as Response;
    }) as typeof fetch;

    const result = await exchangeGoogleCode({
      config: CONFIG,
      code: "the-code",
      verifier: "the-verifier",
      redirectUri: CONFIG.redirectUri,
      fetchImpl,
    });

    expect(result.accessToken).toBe("at-1");
    expect(calls).toHaveLength(1);
    expect(calls[0].init.method).toBe("POST");
    expect(new Headers(calls[0].init.headers as HeadersInit).get("content-type")).toContain(
      "application/x-www-form-urlencoded",
    );
    const body = new URLSearchParams(String(calls[0].init.body));
    expect(body.get("grant_type")).toBe("authorization_code");
    expect(body.get("code")).toBe("the-code");
    expect(body.get("code_verifier")).toBe("the-verifier");
    expect(body.get("client_id")).toBe("client-id");
    expect(body.get("client_secret")).toBe("client-secret");
    expect(body.get("redirect_uri")).toBe(CONFIG.redirectUri);
  });

  it("maps a rejected exchange to a typed error that never echoes the client secret", async () => {
    const fetchImpl = (async () =>
      ({ ok: false, status: 400, text: async () => "invalid_grant" }) as Response) as typeof fetch;
    const error = await exchangeGoogleCode({ config: CONFIG, code: "c", verifier: "v", redirectUri: CONFIG.redirectUri, fetchImpl }).then(
      () => null,
      (err: unknown) => err,
    );
    expect(error).toBeInstanceOf(GoogleOAuthError);
    const googleError = error as GoogleOAuthError;
    expect(googleError.kind).toBe("rejected");
    expect(googleError.message).toContain("400");
    expect(googleError.message).not.toContain("client-secret");
  });

  it("maps a network failure to a request error", async () => {
    const fetchImpl = (async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;
    const error = await exchangeGoogleCode({ config: CONFIG, code: "c", verifier: "v", redirectUri: CONFIG.redirectUri, fetchImpl }).then(
      () => null,
      (err: unknown) => err,
    );
    expect((error as GoogleOAuthError).kind).toBe("request");
  });

  it("fetches userinfo with the bearer token and maps the verified email", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return {
        ok: true,
        status: 200,
        json: async () => ({ sub: "sub-1", email: "Student@Example.com", email_verified: true, name: "Minh Anh" }),
      } as Response;
    }) as typeof fetch;

    const info = await fetchGoogleUserInfo({ accessToken: "at-1", fetchImpl });

    expect(info).toEqual({ sub: "sub-1", email: "Student@Example.com", emailVerified: true, name: "Minh Anh" });
    expect(new Headers(calls[0].init.headers as HeadersInit).get("authorization")).toBe("Bearer at-1");
  });

  it("refuses userinfo without a verified email", async () => {
    const fetchImpl = (async () =>
      ({ ok: true, status: 200, json: async () => ({ sub: "s", email: "a@b.c", email_verified: false }) }) as Response) as typeof fetch;
    const error = await fetchGoogleUserInfo({ accessToken: "at", fetchImpl }).then(
      () => null,
      (err: unknown) => err,
    );
    expect((error as GoogleOAuthError).kind).toBe("rejected");
  });

  it("refuses userinfo without an email claim", async () => {
    const fetchImpl = (async () =>
      ({ ok: true, status: 200, json: async () => ({ sub: "s" }) }) as Response) as typeof fetch;
    const error = await fetchGoogleUserInfo({ accessToken: "at", fetchImpl }).then(
      () => null,
      (err: unknown) => err,
    );
    expect((error as GoogleOAuthError).kind).toBe("rejected");
  });
});
