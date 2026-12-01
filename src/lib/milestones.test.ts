import { describe, expect, it } from "vitest";
import { calendarDayEnd, milestoneDaysLeft, nextScheduleChange, upcomingMilestone } from "./milestones";

describe("course milestones", () => {
  const morning = { id: "a", name: "Morning", dueAt: "2026-11-27T02:00:00.000Z" };
  const afternoon = { id: "b", name: "Afternoon", dueAt: "2026-11-27T08:00:00.000Z" };

  it("advances to the next moment on the same day, then completes at the exact deadline", () => {
    const milestones = [afternoon, morning];
    expect(upcomingMilestone(milestones, new Date("2026-11-27T01:59:59.999Z"))).toEqual(morning);
    expect(upcomingMilestone(milestones, new Date(morning.dueAt))).toEqual(afternoon);
    expect(upcomingMilestone(milestones, new Date(afternoon.dueAt))).toBeUndefined();
    expect(upcomingMilestone([], new Date(morning.dueAt))).toBeUndefined();
  });

  it("uses the viewer's calendar and honors the labeled day for date-only milestones", () => {
    const now = new Date("2026-11-26T18:00:00Z");
    expect(milestoneDaysLeft(morning, now, "Asia/Ho_Chi_Minh")).toBe(0);
    expect(milestoneDaysLeft(afternoon, now, "UTC")).toBe(1);
    const day = { ...morning, calendarDay: "2026-11-27", dueAt: "2026-11-28T00:00:00.000Z" };
    expect(milestoneDaysLeft(day, now, "Asia/Ho_Chi_Minh")).toBe(0);
  });

  it("keeps calendar days through local midnight across DST and month boundaries", () => {
    expect(calendarDayEnd("2026-11-01", "America/New_York")).toBe("2026-11-02T05:00:00.000Z");
    expect(calendarDayEnd("2026-12-31", "Asia/Ho_Chi_Minh")).toBe("2026-12-31T17:00:00.000Z");
  });

  it("handles the end of year 9999 and orders expanded UTC years chronologically", () => {
    expect(calendarDayEnd("9999-12-31", "UTC")).toBe("+010000-01-01T00:00:00.000Z");
    expect(calendarDayEnd("9999-12-31", "Asia/Ho_Chi_Minh")).toBe("9999-12-31T17:00:00.000Z");
    const last = { ...morning, dueAt: "9999-12-31T23:00:00.000Z" };
    const later = { ...afternoon, dueAt: "+010000-01-01T01:00:00.000Z" };
    expect(upcomingMilestone([later, last], new Date("9999-12-31T12:00:00Z"))).toEqual(last);
    expect(nextScheduleChange(later.dueAt, new Date("9999-12-31T12:00:00Z"), "UTC"))
      .toBe(Date.parse("+010000-01-01T00:00:00.000Z"));
  });
});
