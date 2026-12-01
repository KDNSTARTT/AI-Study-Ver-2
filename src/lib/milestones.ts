import type { Course, CourseMilestone, DeadlineItem } from "./types";

export const DEFAULT_COURSE_TIME_ZONE = "Asia/Ho_Chi_Minh";
export const COURSE_TIME_ZONE_COOKIE = "COURSE_TIME_ZONE";
export const DASHBOARD_DEADLINE_WINDOW_DAYS = 7;

export function courseTimeZone(value?: string): string {
  if (value && value.length <= 100) {
    try {
      return new Intl.DateTimeFormat("en", { timeZone: value }).resolvedOptions().timeZone;
    } catch {
      // An invalid browser/user preference falls back to the project timezone.
    }
  }
  return DEFAULT_COURSE_TIME_ZONE;
}

function dayFormatter(timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone, calendar: "gregory", numberingSystem: "latn", era: "short",
    year: "numeric", month: "numeric", day: "numeric",
  });
}

const DAY_MS = 86_400_000;

function localCalendarDay(value: Date | number, formatter: Intl.DateTimeFormat): number {
  const parts = Object.fromEntries(formatter.formatToParts(value).map(({ type, value }) => [type, value]));
  const year = Number(parts.year);
  return new Date(0).setUTCFullYear(parts.era === "BC" ? 1 - year : year, Number(parts.month) - 1, Number(parts.day));
}

function endOfLocalDay(day: number, formatter: Intl.DateTimeFormat): number {
  const target = day + DAY_MS;
  // Find the first millisecond of the next local day, even when that day
  // starts later than 00:00 because of a timezone transition.
  let start = target - DAY_MS;
  let end = target + DAY_MS;
  while (start < end) {
    const middle = Math.floor((start + end) / 2);
    if (localCalendarDay(middle, formatter) < target) start = middle + 1;
    else end = middle;
  }
  return start;
}

export function calendarDayEnd(day: string, timeZone: string): string {
  return new Date(endOfLocalDay(Date.parse(day), dayFormatter(timeZone))).toISOString();
}

export function upcomingMilestone(milestones: readonly CourseMilestone[], now: Date): CourseMilestone | undefined {
  let nearest: CourseMilestone | undefined;
  let nearestTime = Infinity;
  for (const milestone of milestones) {
    const due = Date.parse(milestone.dueAt);
    if (due > now.getTime() && due < nearestTime) {
      nearest = milestone;
      nearestTime = due;
    }
  }
  return nearest;
}

export function milestoneDaysLeft(milestone: CourseMilestone, now: Date, timeZone: string): number {
  const formatter = dayFormatter(timeZone);
  const today = localCalendarDay(now, formatter);
  const scheduledDay = milestone.calendarDay
    ? Date.parse(milestone.calendarDay)
    : localCalendarDay(Date.parse(milestone.dueAt), formatter);
  return Math.max(0, (scheduledDay - today) / DAY_MS);
}

export function nextScheduleChange(dueAt: string, now: Date, timeZone: string): number {
  const formatter = dayFormatter(timeZone);
  const midnight = endOfLocalDay(localCalendarDay(now, formatter), formatter);
  return Math.min(Date.parse(dueAt), midnight);
}

export function dashboardSchedule(courses: readonly Course[], now: Date, timeZone: string) {
  const deadlines: DeadlineItem[] = [];
  const focusCourses = courses.map((course) => {
    const { id, name, code } = course;
    const next = upcomingMilestone(course.milestones, now);
    if (!next) return { id, name, code };
    const daysLeft = milestoneDaysLeft(next, now, timeZone);
    deadlines.push({
      id: `exam-${id}`,
      kind: "exam",
      title: next.name ?? name,
      defaultMilestone: next.name === null,
      courseId: id,
      courseName: name,
      courseCode: code,
      dueAt: next.dueAt,
      daysLeft,
    });
    return { id, name, code, examDate: next.dueAt, examName: next.name ?? undefined, examDays: daysLeft };
  });
  deadlines.sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
  return { deadlines, focusCourses, nextDueAt: deadlines[0]?.dueAt };
}
