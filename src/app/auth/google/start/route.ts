// /auth/google/start (phase 9b): the hand-rolled OAuth entry. Parks a state
// and a PKCE verifier in short-lived httpOnly cookies, then redirects to
// Google's consent screen. Without a configured client this is a generic
// bounce back to /sign-in (the button is hidden anyway — the mode probe).

import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";

import {
  GOOGLE_OAUTH_COOKIE_TTL_S,
  GOOGLE_OAUTH_STATE_COOKIE,
  GOOGLE_OAUTH_VERIFIER_COOKIE,
  buildGoogleAuthUrl,
  generatePkcePair,
  generateState,
  googleRedirectUri,
  resolveGoogleConfig,
} from "@/lib/auth/google";

function fail(request: NextRequest): NextResponse {
  return NextResponse.redirect(new URL("/sign-in?error=google_failed", request.url));
}

export async function GET(request: NextRequest) {
  let clientId: string;
  try {
    clientId = resolveGoogleConfig().clientId;
  } catch {
    return fail(request);
  }

  const state = generateState();
  const { verifier, challenge } = generatePkcePair();
  const redirectUri = googleRedirectUri(new URL(request.url).origin);

  const secure = process.env.NODE_ENV === "production";
  const jar = await cookies();
  const base = { httpOnly: true, sameSite: "lax" as const, secure, path: "/", maxAge: GOOGLE_OAUTH_COOKIE_TTL_S };
  jar.set(GOOGLE_OAUTH_STATE_COOKIE, state, base);
  jar.set(GOOGLE_OAUTH_VERIFIER_COOKIE, verifier, base);

  return NextResponse.redirect(
    buildGoogleAuthUrl({ clientId, redirectUri, state, challenge }),
  );
}
