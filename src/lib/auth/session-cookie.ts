// The ONE session-cookie writer (phase 9b): the auth actions and the Google
// callback route both go through here so the cookie contract (httpOnly,
// sameSite=lax, secure only in production, 30-day maxAge) cannot drift
// between the password path and the OAuth path.

import { cookies } from "next/headers";

import { SESSION_COOKIE_NAME, SESSION_TTL_MS } from "./session-constants";

export async function setSessionCookie(token: string): Promise<void> {
  (await cookies()).set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}
