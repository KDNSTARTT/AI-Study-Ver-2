import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The middleware only gates on cookie presence (never positive auth) — but the
// phase 9a recovery surfaces (/verify-email, /forgot-password, /reset-password)
// run BEFORE any session exists, so they must be public like /sign-in.
// Regression guard for the live-smoke finding: sign-up completed, the OTP was
// sent, and the middleware bounced the brand-new user off /verify-email.

vi.mock("@/lib/cloudflare/config", () => ({
  isD1EnvPresent: () => true,
}));

const { middleware } = await import("./middleware");

function request(path: string, withSession = false) {
  return new NextRequest(`http://localhost:3000${path}`, {
    headers: withSession ? { cookie: "ai_study_session=tok" } : {},
  });
}

function isRedirectToSignIn(response: Response): boolean {
  return response.status === 307 && response.headers.get("location")?.includes("/sign-in") === true;
}

beforeEach(() => {});

describe("middleware gate", () => {
  it("keeps the phase 9a recovery surfaces public without a session", async () => {
    for (const path of ["/verify-email?email=a@b.c", "/forgot-password", "/reset-password?token=t"]) {
      const response = await middleware(request(path));
      expect(isRedirectToSignIn(response), path).toBe(false);
    }
  });

  it("keeps /sign-in reachable with and without a session (the no-bounce rule)", async () => {
    expect(isRedirectToSignIn(await middleware(request("/sign-in")))).toBe(false);
    expect(isRedirectToSignIn(await middleware(request("/sign-in", true)))).toBe(false);
  });

  it("keeps the Google OAuth entry and callback reachable without a session", async () => {
    // The OAuth flow runs for users who by definition have no session yet:
    // /start must reach the route handler (which redirects to Google), and
    // /callback must be able to create the session it then sets. Regression
    // guard for the live finding: the middleware bounced the unauthenticated
    // click straight back to /sign-in before the route ever ran.
    for (const path of ["/auth/google/start", "/auth/google/callback?code=c&state=s"]) {
      const response = await middleware(request(path));
      expect(isRedirectToSignIn(response), path).toBe(false);
    }
  });

  it("still gates app pages without a session", async () => {
    expect(isRedirectToSignIn(await middleware(request("/courses")))).toBe(true);
    expect(isRedirectToSignIn(await middleware(request("/account")))).toBe(true);
  });
});
