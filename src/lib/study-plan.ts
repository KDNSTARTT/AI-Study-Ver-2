import { DEFAULT_COURSE_TIME_ZONE } from "./milestones";

const planDay = new Intl.DateTimeFormat("sv-SE", { timeZone: DEFAULT_COURSE_TIME_ZONE });

export function studyPlanDay(date: Date): string {
  return planDay.format(date);
}

export function studyPlanDate(day: string): Date {
  return new Date(`${day}T12:00:00Z`);
}
