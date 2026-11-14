// Per-email brute-force limiter for signIn/signUp (phase 8 audit P1-7). The
// engine is the phase-6 sliding-window limiter (src/lib/rate-limit.ts); this
// module only fixes the auth-specific shape: keyed by the normalized email,
// shared window/max for both actions, one instance per process.
// Revisit with a shared store only if the app is ever deployed multi-instance.

import { createRateLimiter, type RateLimiter } from "../rate-limit";

export const AUTH_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const AUTH_LIMIT_MAX_ATTEMPTS = 10;

export function createAuthLimiter(now: () => number = Date.now): RateLimiter {
  return createRateLimiter(
    { windowMs: AUTH_LIMIT_WINDOW_MS, max: AUTH_LIMIT_MAX_ATTEMPTS },
    now,
  );
}
