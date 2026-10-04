import { describe, expect, it } from "vitest";

import { greetingKeyForHour } from "./greeting";

describe("greetingKeyForHour", () => {
  it("greets morning from 05:00 up to 11:59", () => {
    expect(greetingKeyForHour(5)).toBe("greetingMorning");
    expect(greetingKeyForHour(11)).toBe("greetingMorning");
  });

  it("greets afternoon from 12:00 up to 17:59", () => {
    expect(greetingKeyForHour(12)).toBe("greetingAfternoon");
    expect(greetingKeyForHour(17)).toBe("greetingAfternoon");
  });

  it("greets evening from 18:00 through the night", () => {
    expect(greetingKeyForHour(18)).toBe("greetingEvening");
    expect(greetingKeyForHour(23)).toBe("greetingEvening");
    expect(greetingKeyForHour(0)).toBe("greetingEvening");
    expect(greetingKeyForHour(4)).toBe("greetingEvening");
  });

  it("covers all 24 hours with no gap or duplicate boundary", () => {
    const seen = Array.from({ length: 24 }, (_, h) => greetingKeyForHour(h));
    expect(seen.every(Boolean)).toBe(true);
    expect(seen.filter((k) => k === "greetingMorning")).toHaveLength(7);
    expect(seen.filter((k) => k === "greetingAfternoon")).toHaveLength(6);
    expect(seen.filter((k) => k === "greetingEvening")).toHaveLength(11);
  });
});
