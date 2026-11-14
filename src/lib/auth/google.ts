// Hand-rolled Google OAuth core (phase 9b) — the phase 8 deferral reversed.
// Authorization Code flow with PKCE: /auth/google/start parks a state and a
// PKCE verifier in short-lived httpOnly cookies and redirects to Google;
// /auth/google/callback checks the state, exchanges the code with the client
// secret (the verifier proving possession of the original request), fetches
// userinfo and links-or-creates the account. Plain fetch, no SDK (the
// AI-gateway taste); errors are typed and never echo the client secret.

import { createHash, randomBytes } from "node:crypto";

export const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
export const GOOGLE_USERINFO_ENDPOINT = "https://openidconnect.googleapis.com/v1/userinfo";

export const GOOGLE_OAUTH_STATE_COOKIE = "google_oauth_state";
export const GOOGLE_OAUTH_VERIFIER_COOKIE = "google_oauth_verifier";
/** 10 minutes: enough to finish a consent screen, short enough to expire fast. */
export const GOOGLE_OAUTH_COOKIE_TTL_S = 600;

export type GoogleOAuthErrorKind = "config" | "request" | "rejected";

export class GoogleOAuthError extends Error {
  readonly kind: GoogleOAuthErrorKind;
  readonly status?: number;

  constructor(kind: GoogleOAuthErrorKind, message: string, status?: number) {
    super(message);
    this.name = "GoogleOAuthError";
    this.kind = kind;
    this.status = status;
  }
}

export type GoogleEnv = Record<string, string | undefined>;

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
}

/** Resolved at call time (the getAIConfig pattern): builds stay key-free. */
export function resolveGoogleConfig(env: GoogleEnv = process.env): GoogleConfig {
  const clientId = (env.GOOGLE_CLIENT_ID ?? "").trim();
  const clientSecret = (env.GOOGLE_CLIENT_SECRET ?? "").trim();

  const missing: string[] = [];
  if (!clientId) missing.push("GOOGLE_CLIENT_ID");
  if (!clientSecret) missing.push("GOOGLE_CLIENT_SECRET");
  if (missing.length > 0) {
    throw new GoogleOAuthError("config", `google oauth is not configured, missing env vars: ${missing.join(", ")}`);
  }
  return { clientId, clientSecret };
}

export function generateState(): string {
  return randomBytes(32).toString("base64url");
}

export interface PkcePair {
  /** The code_verifier — lives only in the short-lived cookie. */
  verifier: string;
  /** base64url(SHA-256(verifier)) — the only part Google sees up front. */
  challenge: string;
}

export function generatePkcePair(): PkcePair {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function buildGoogleAuthUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  challenge: string;
}): string {
  const url = new URL(GOOGLE_AUTH_ENDPOINT);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", input.state);
  url.searchParams.set("code_challenge", input.challenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

export function googleRedirectUri(requestOrigin: string, env: GoogleEnv = process.env): string {
  const explicit = (env.GOOGLE_REDIRECT_URI ?? "").trim();
  if (explicit) return explicit;
  return `${requestOrigin.replace(/\/+$/, "")}/auth/google/callback`;
}

export async function exchangeGoogleCode(input: {
  config: GoogleConfig;
  code: string;
  verifier: string;
  redirectUri: string;
  fetchImpl?: typeof fetch;
  tokenEndpoint?: string;
}): Promise<{ accessToken: string }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const endpoint = input.tokenEndpoint ?? GOOGLE_TOKEN_ENDPOINT;

  let response: Response;
  try {
    response = await fetchImpl(endpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: input.code,
        code_verifier: input.verifier,
        client_id: input.config.clientId,
        client_secret: input.config.clientSecret,
        redirect_uri: input.redirectUri,
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    throw new GoogleOAuthError("request", `google token request failed: ${err instanceof Error ? err.message : "unknown error"}`);
  }

  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    throw new GoogleOAuthError("rejected", `google rejected the token exchange (HTTP ${response.status})${detail ? `: ${detail}` : ""}`, response.status);
  }

  const payload = (await response.json().catch(() => null)) as { access_token?: string } | null;
  if (!payload?.access_token) {
    throw new GoogleOAuthError("rejected", "google token response carried no access_token");
  }
  return { accessToken: payload.access_token };
}

export interface GoogleUserInfo {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
}

export async function fetchGoogleUserInfo(input: {
  accessToken: string;
  fetchImpl?: typeof fetch;
  userinfoEndpoint?: string;
}): Promise<GoogleUserInfo> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const endpoint = input.userinfoEndpoint ?? GOOGLE_USERINFO_ENDPOINT;

  let response: Response;
  try {
    response = await fetchImpl(endpoint, {
      headers: { authorization: `Bearer ${input.accessToken}` },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    throw new GoogleOAuthError("request", `google userinfo request failed: ${err instanceof Error ? err.message : "unknown error"}`);
  }

  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    throw new GoogleOAuthError("rejected", `google userinfo refused (HTTP ${response.status})${detail ? `: ${detail}` : ""}`, response.status);
  }

  const payload = (await response.json().catch(() => null)) as
    | { sub?: string; email?: string; email_verified?: boolean; name?: string }
    | null;
  if (!payload?.sub || !payload.email) {
    throw new GoogleOAuthError("rejected", "google userinfo response is missing the sub/email claims");
  }
  // The find-or-create keys on a GOOGLE-verified email; an unverified claim
  // must never link or create an account.
  if (payload.email_verified !== true) {
    throw new GoogleOAuthError("rejected", "google userinfo email is not verified");
  }
  return { sub: payload.sub, email: payload.email, emailVerified: true, name: payload.name ?? null };
}
