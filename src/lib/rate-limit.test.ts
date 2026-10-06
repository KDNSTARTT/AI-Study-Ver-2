import { describe, expect, it } from "vitest";

import { createRateLimiter } from "./rate-limit";

describe("createRateLimiter", () => {
  it("allows turns under the limit and denies the one over it", () => {
    const time = () => 1_000;
    const limiter = createRateLimiter({ windowMs: 60_000, max: 3 }, time);

    expect(limiter.check("u1").allowed).toBe(true);
    expect(limiter.check("u1").allowed).toBe(true);
    expect(limiter.check("u1").allowed).toBe(true);

    const denied = limiter.check("u1");
    expect(denied.allowed).toBe(false);
    expect(denied.retryAfterMs).toBeGreaterThan(0);
    expect(denied.retryAfterMs).toBeLessThanOrEqual(60_000);
  });

  it("isolates keys", () => {
    const time = () => 1_000;
    const limiter = createRateLimiter({ windowMs: 60_000, max: 1 }, time);

    expect(limiter.check("u1").allowed).toBe(true);
    expect(limiter.check("u2").allowed).toBe(true);
    expect(limiter.check("u1").allowed).toBe(false);
  });

  it("allows again once the window has passed", () => {
    let time = 1_000;
    const limiter = createRateLimiter({ windowMs: 60_000, max: 1 }, () => time);

    expect(limiter.check("u1").allowed).toBe(true);
    time += 60_000;
    expect(limiter.check("u1").allowed).toBe(true);
  });

  it("does not count turns older than the window", () => {
    let time = 1_000;
    const limiter = createRateLimiter({ windowMs: 60_000, max: 2 }, () => time);

    limiter.check("u1");
    time += 61_000;
    limiter.check("u1");
    time += 1_000;
    // the first turn aged out of the window; only the second one counts
    expect(limiter.check("u1").allowed).toBe(true);
  });

  it("deletes keys whose turns have fully aged out of the window", () => {
    let time = 1_000;
    const limiter = createRateLimiter({ windowMs: 60_000, max: 1 }, () => time);

    limiter.check("u1");
    expect(limiter.size()).toBe(1);

    time += 61_000;
    limiter.check("u2");

    // the sweep dropped u1 (fully aged) and kept only u2
    expect(limiter.size()).toBe(1);
    // and u1's budget is untouched by the cleanup
    expect(limiter.check("u1").allowed).toBe(true);
  });
});
