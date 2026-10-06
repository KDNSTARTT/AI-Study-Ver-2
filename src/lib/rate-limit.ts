// In-memory sliding-window rate limiter. Single-instance by design:
// the app runs as one Node process, so a per-process Map is the whole state.
// Revisit with a shared store only if the app is ever deployed multi-instance.

export interface RateLimitResult {
  allowed: boolean;
  /** ms until the next turn is allowed; 0 when allowed. */
  retryAfterMs: number;
}

export interface RateLimiter {
  check(key: string): RateLimitResult;
}

export function createRateLimiter(
  options: { windowMs: number; max: number },
  now: () => number = Date.now,
): RateLimiter {
  const { windowMs, max } = options;
  const turns = new Map<string, number[]>();

  return {
    check(key: string): RateLimitResult {
      const currentTime = now();
      const recent = (turns.get(key) ?? []).filter((t) => currentTime - t < windowMs);
      if (recent.length >= max) {
        const retryAfterMs = recent[0] + windowMs - currentTime;
        turns.set(key, recent);
        return { allowed: false, retryAfterMs };
      }
      recent.push(currentTime);
      turns.set(key, recent);
      return { allowed: true, retryAfterMs: 0 };
    },
  };
}
