import { describe, expect, it } from "vitest";
import {
  AUTH_LIMIT_MAX_ATTEMPTS,
  AUTH_LIMIT_WINDOW_MS,
  createAuthLimiter,
} from "./limiter";

const HOUR = 60 * 60 * 1000;

describe("createAuthLimiter", () => {
  it(`allows ${AUTH_LIMIT_MAX_ATTEMPTS} attempts per ${AUTH_LIMIT_WINDOW_MS / 60000} minutes per email, then blocks`, () => {
    const now = 0;
    const limiter = createAuthLimiter(() => now);

    for (let i = 0; i < AUTH_LIMIT_MAX_ATTEMPTS; i += 1) {
      expect(limiter.check("student@example.com").allowed).toBe(true);
    }

    const blocked = limiter.check("student@example.com");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBe(AUTH_LIMIT_WINDOW_MS);
  });

  it("keys attempts per email, not globally", () => {
    const now = 0;
    const limiter = createAuthLimiter(() => now);

    for (let i = 0; i < AUTH_LIMIT_MAX_ATTEMPTS; i += 1) {
      limiter.check("student@example.com");
    }

    expect(limiter.check("other@example.com").allowed).toBe(true);
    expect(limiter.check("student@example.com").allowed).toBe(false);
  });

  it("lets the email retry after the window ages out", () => {
    let now = 0;
    const limiter = createAuthLimiter(() => now);

    for (let i = 0; i < AUTH_LIMIT_MAX_ATTEMPTS; i += 1) {
      limiter.check("student@example.com");
    }
    now = AUTH_LIMIT_WINDOW_MS + 1;

    expect(limiter.check("student@example.com").allowed).toBe(true);
  });

  it("keeps the key map bounded to emails seen inside the window", () => {
    let now = 0;
    const limiter = createAuthLimiter(() => now);

    limiter.check("a@example.com");
    now = HOUR;
    limiter.check("b@example.com");

    expect(limiter.size()).toBe(1);
  });
});
