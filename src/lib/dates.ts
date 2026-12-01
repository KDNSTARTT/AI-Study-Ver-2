import { studyPlanDay } from "./study-plan";

/**
 * Whole days from today until the given ISO date (negative = in the past), on
 * the app's Vietnam calendar day. Deadlines are entered as Vietnam calendar
 * days, so the countdown must compare the same convention; anchoring to the
 * process-local midnight made a UTC server disagree with the entered day.
 */
export function daysUntil(iso: string): number {
  const day = (d: Date) => Date.parse(`${studyPlanDay(d)}T00:00:00Z`);
  return Math.round((day(new Date(iso)) - day(new Date())) / 86_400_000);
}
