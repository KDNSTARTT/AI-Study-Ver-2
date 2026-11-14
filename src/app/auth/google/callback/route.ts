// /auth/google/callback (phase 9b): state check, code exchange with the
// client secret (the PKCE verifier cookie proving the original request),
// userinfo fetch, then find-or-create by the Google-verified email:
//   existing identity            -> sign straight in
//   existing user with the email -> LINK the identity (no enumeration)
//   otherwise                    -> create a Google-only user (email
//                                   pre-verified, non-scrypt password
//                                   sentinel so verify always fails)
// and the session starts exactly like password sign-in. Every failure is the
// same generic redirect to /sign-in?error=google_failed — nothing reveals
// which emails exist.

import { randomBytes, randomUUID } from "node:crypto";

import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";

import { createD1AuthStore } from "@/lib/auth/d1-store";
import { normalizeEmail } from "@/lib/auth/email";
import {
  GOOGLE_OAUTH_STATE_COOKIE,
  GOOGLE_OAUTH_VERIFIER_COOKIE,
  exchangeGoogleCode,
  fetchGoogleUserInfo,
  googleRedirectUri,
  resolveGoogleConfig,
} from "@/lib/auth/google";
import { createSession } from "@/lib/auth/session";
import { setSessionCookie } from "@/lib/auth/session-cookie";
import { displayNameFromAuthUser } from "@/lib/data-provider";
import { d1Env } from "@/lib/cloudflare/config";
import { D1Client } from "@/lib/cloudflare/d1-client";

function fail(request: NextRequest): NextResponse {
  return NextResponse.redirect(new URL("/sign-in?error=google_failed", request.url));
}

export async function GET(request: NextRequest) {
  const jar = await cookies();
  const state = request.nextUrl.searchParams.get("state");
  const code = request.nextUrl.searchParams.get("code");
  const expectedState = jar.get(GOOGLE_OAUTH_STATE_COOKIE)?.value;
  const verifier = jar.get(GOOGLE_OAUTH_VERIFIER_COOKIE)?.value;

  // The one-use pair dies with this request, whatever the outcome.
  jar.delete(GOOGLE_OAUTH_STATE_COOKIE);
  jar.delete(GOOGLE_OAUTH_VERIFIER_COOKIE);

  if (!state || !code || !expectedState || state !== expectedState || !verifier) {
    return fail(request);
  }

  let config: ReturnType<typeof resolveGoogleConfig>;
  try {
    config = resolveGoogleConfig();
  } catch {
    return fail(request);
  }

  const env = d1Env();
  if (!env) return fail(request);
  const store = createD1AuthStore(new D1Client(env));

  try {
    const { accessToken } = await exchangeGoogleCode({
      config,
      code,
      verifier,
      redirectUri: googleRedirectUri(new URL(request.url).origin),
    });
    const info = await fetchGoogleUserInfo({ accessToken });

    // Belt-and-braces beside fetchGoogleUserInfo's own refusal: this route
    // makes the link-or-create decision, so it re-checks the claim itself.
    if (!info.emailVerified) return fail(request);
    const normalized = normalizeEmail(info.email);

    let user = null as Awaited<ReturnType<typeof store.findUserById>> | null;
    const identity = await store.identities.findByProviderSub("google", info.sub);
    if (identity) {
      user = await store.findUserById(identity.userId);
    }
    if (!user) {
      const existing = await store.findUserByEmail(normalized);
      if (existing) {
        // Google verified the email: an existing password account links
        // automatically instead of erroring (the plan's linking rule).
        user = existing;
        // The Task 8 decision (Task 5 audit #5): Google's email proof is
        // stronger than a password reset's (which already flips the flag),
        // so the link path verifies too — a linked account then signs in by
        // password without the OTP step.
        if (existing.email_verified !== 1) {
          await store.setEmailVerified(existing.id, 1);
          user = { ...existing, email_verified: 1 };
        }
        await store.identities.insert({
          id: randomUUID(),
          userId: existing.id,
          provider: "google",
          providerSub: info.sub,
          createdAt: new Date().toISOString(),
        });
      }
    }
    if (!user) {
      user = await store.createUser({
        email: normalized,
        // Unknowable sentinel: the column is NOT NULL and verify always
        // answers false (a non-scrypt shape). The forgot-password flow is how
        // such an account sets its first real password (phase 9a contract).
        passwordHash: `oauth:${randomBytes(32).toString("hex")}`,
        fullName: displayNameFromAuthUser({ full_name: info.name ?? "" }, normalized),
        emailVerified: 1,
      });
      await store.identities.insert({
        id: randomUUID(),
        userId: user.id,
        provider: "google",
        providerSub: info.sub,
        createdAt: new Date().toISOString(),
      });
    }

    const created = await createSession(store, user.id);
    await setSessionCookie(created.token);
    return NextResponse.redirect(new URL("/", request.url));
  } catch (error) {
    console.error("[google-oauth] callback failed:", error instanceof Error ? error.message : error);
    return fail(request);
  }
}
