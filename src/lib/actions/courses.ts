"use server";

import { revalidatePath } from "next/cache";

import { getDataProvider } from "@/lib/data-provider";
import { COURSE_GOAL_MAX, COURSE_NAME_MAX } from "@/lib/constants";
import type { CourseColor } from "@/lib/types";

const COLORS: CourseColor[] = ["primary", "amber", "green"];

export async function createCourseAction(input: {
  name: string;
  goal: string;
  color: string;
  examDate: string;
}): Promise<{ ok: boolean }> {
  const name = input.name.trim().slice(0, COURSE_NAME_MAX);
  if (!name) return { ok: false };

  const parsedDate = new Date(input.examDate);
  const examDate = Number.isNaN(parsedDate.getTime()) ? fallbackExamDate() : parsedDate.toISOString();
  const color: CourseColor = COLORS.includes(input.color as CourseColor)
    ? (input.color as CourseColor)
    : "primary";

  await getDataProvider().createCourse({
    name,
    goal: input.goal.trim().slice(0, COURSE_GOAL_MAX),
    color,
    examDate,
  });
  revalidatePath("/");
  revalidatePath("/courses");
  return { ok: true };
}

function fallbackExamDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 30);
  return d.toISOString();
}
