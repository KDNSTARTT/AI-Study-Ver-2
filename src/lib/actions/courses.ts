"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getDataProvider } from "@/lib/data-provider";
import { COURSE_GOAL_MAX, COURSE_NAME_MAX } from "@/lib/constants";
import { calendarDayEnd, courseTimeZone } from "@/lib/milestones";
import type { CourseColor } from "@/lib/types";

const COLORS: CourseColor[] = ["primary", "amber", "green"];
const examDay = z.iso.date();

export async function createCourseAction(input: {
  name: string;
  goal: string;
  color: string;
  examDate?: string;
  timeZone?: string;
}): Promise<{ ok: boolean }> {
  const name = input.name.trim().slice(0, COURSE_NAME_MAX);
  if (!name) return { ok: false };

  const date = input.examDate?.trim();
  if (date && !examDay.safeParse(date).success) return { ok: false };
  const color: CourseColor = COLORS.includes(input.color as CourseColor)
    ? (input.color as CourseColor)
    : "primary";

  await getDataProvider().createCourse({
    name,
    goal: input.goal.trim().slice(0, COURSE_GOAL_MAX),
    color,
    examDate: date ? calendarDayEnd(date, courseTimeZone(input.timeZone)) : undefined,
    ...(date ? { examDay: date } : {}),
  });
  revalidatePath("/");
  revalidatePath("/courses");
  return { ok: true };
}
