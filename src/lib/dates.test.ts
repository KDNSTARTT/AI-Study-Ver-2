import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { daysUntil } from "./dates";

describe("daysUntil on the Vietnam calendar day", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // The audit probe: 01:00 in Vietnam on 2026-11-28 = 18:00Z on 2026-11-27,
    // where a UTC server's calendar day disagrees with the Vietnam day.
    vi.setSystemTime(new Date("2026-11-27T18:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("counts a deadline entered as today as due today", () => {
    expect(daysUntil("2026-11-28T00:00:00.000Z")).toBe(0);
    expect(daysUntil("2026-11-28")).toBe(0);
  });

  it("marks yesterday's deadline as overdue", () => {
    expect(daysUntil("2026-11-27T00:00:00.000Z")).toBe(-1);
  });

  it("counts whole days to a future deadline", () => {
    expect(daysUntil("2026-11-29")).toBe(1);
    expect(daysUntil("2026-12-05")).toBe(7);
  });

  it("backs relative-day displays with the same calendar day", () => {
    expect(-daysUntil("2026-11-25T13:00:00.000Z")).toBe(3);
  });
});
