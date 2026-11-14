// In-memory sliding-window rate limiter (audit F5). Single-instance by design:
// the app runs as one Node process, so a per-process Map is the whole state.
// Revisit with a shared store only if the app is ever deployed multi-instance.

export interface RateLimitResult {
  allowed: boolean;
  /** ms until the next turn is allowed; 0 when allowed. */
  retryAfterMs: number;
}

export interface RateLimiter {
  check(key: string): RateLimitResult;
  /** Diagnostic: how many keys are currently tracked (drives the cleanup test). */
  size(): number;
}

export function createRateLimiter(
  options: { windowMs: number; max: number },
  now: () => number = Date.now,
): RateLimiter {
  const { windowMs, max } = options;
  const turns = new Map<string, number[]>();

  // Drop keys whose turns have fully aged out, trimming stale stamps on the
  // survivors. Runs on every check: O(entries) per turn is trivial at pilot
  // scale and keeps the Map bounded to users seen inside the last window.
  function pruneExpired(currentTime: number): void {
    for (const [key, stamps] of turns) {
      const recent = stamps.filter((t) => currentTime - t < windowMs);
      if (recent.length === 0) turns.delete(key);
      else if (recent.length !== stamps.length) turns.set(key, recent);
    }
  }

  return {
    check(key: string): RateLimitResult {
      const currentTime = now();
      pruneExpired(currentTime);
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

    size(): number {
      return turns.size;
    },
  };
}
