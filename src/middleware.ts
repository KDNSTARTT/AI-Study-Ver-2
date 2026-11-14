import { NextResponse, type NextRequest } from "next/server";

import { SESSION_COOKIE_NAME } from "@/lib/auth/session-constants";
import { isD1EnvPresent } from "@/lib/cloudflare/config";

const SIGN_IN_PATH = "/sign-in";

// The pre-auth surfaces: sign-in itself plus the phase 9a recovery flow,
// which by design runs WITHOUT a session (an unverified sign-up has none; a
// locked-out user has none). Found live in the phase 9a smoke: sign-up
// completed and the OTP was sent, then the gate bounced the new user off
// /verify-email back to /sign-in.
const PUBLIC_PATHS = new Set([
  SIGN_IN_PATH,
  "/verify-email",
  "/forgot-password",
  "/reset-password",
  // The Google OAuth flow runs for users who by definition have no session
  // yet: /start redirects to Google's consent screen and /callback creates
  // the session it then sets. Found live: the gate bounced the unauthenticated
  // click straight back to /sign-in before the route ever ran.
  "/auth/google/start",
  "/auth/google/callback",
]);

export async function middleware(request: NextRequest) {
  // Mock mode (no D1 vars): Phase 1 demo, no auth gate. The D1 probe uses
  // edge-safe imports only (the full data-provider graph pulls next/headers +
  // node:crypto, which the middleware runtime must not load).
  if (!isD1EnvPresent()) return NextResponse.next();

  const { pathname } = request.nextUrl;
  const isPublic = PUBLIC_PATHS.has(pathname);
  const hasSession = Boolean(request.cookies.get(SESSION_COOKIE_NAME)?.value);

  // Cookie presence only — the real validation (expiry, revocation, user
  // lookup) happens in the data layer, and getSessionProvider redirects a
  // stale cookie to /sign-in instead of erroring. The middleware must NOT
  // bounce a cookie-bearing request off /sign-in: presence proves nothing
  // (stale/revoked cookie), and bounce + data-layer redirect would loop
  // (proven live in the Task 7 stale-cookie check) — a valid user visiting
  // /sign-in just sees the form.
  if (!hasSession && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = SIGN_IN_PATH;
    url.search = "";
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
