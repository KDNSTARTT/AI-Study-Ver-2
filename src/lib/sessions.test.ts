import { describe, expect, it } from "vitest";

import { MAX_SESSION_MINUTES, MIN_SESSION_MINUTES, minutesFromElapsed } from "./sessions";

describe("minutesFromElapsed", () => {
  it("clamps measured minutes into the 1–120 range", () => {
    expect(MIN_SESSION_MINUTES).toBe(1);
    expect(MAX_SESSION_MINUTES).toBe(120);
    expect(minutesFromElapsed(0)).toBe(1);
    expect(minutesFromElapsed(-5_000)).toBe(1);
    expect(minutesFromElapsed(30_000)).toBe(1); // rounds to 0 -> clamped up
    expect(minutesFromElapsed(60_000)).toBe(1);
    expect(minutesFromElapsed(90_000)).toBe(2);
    expect(minutesFromElapsed(45 * 60_000 + 20_000)).toBe(45);
    expect(minutesFromElapsed(120 * 60_000)).toBe(120);
    expect(minutesFromElapsed(121 * 60_000)).toBe(120);
    expect(minutesFromElapsed(48 * 60 * 60_000)).toBe(120); // abandoned tab
    expect(minutesFromElapsed(Number.NaN)).toBe(1);
  });
});
