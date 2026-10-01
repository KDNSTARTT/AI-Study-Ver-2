import type { CourseColor } from "./types";

/** Soft background + matching text classes for the three course accent colors. */
export const COURSE_SOFT_CLASS: Record<CourseColor, string> = {
  primary: "bg-primary-soft text-primary",
  amber: "bg-amber-soft text-amber",
  green: "bg-green-soft text-green",
};
