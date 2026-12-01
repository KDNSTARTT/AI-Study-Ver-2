"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDataProvider } from "@/lib/data-provider";

const milestone = z.object({
  name: z.string().trim().min(1).max(120),
  dueAt: z.iso.datetime(),
});
const id = z.string().min(1).max(200);

function refreshCourse(courseId: string) {
  revalidatePath(`/courses/${courseId}`);
  revalidatePath("/courses");
  revalidatePath("/");
}

export async function saveCourseMilestoneAction(courseId: string, milestoneId: string | undefined, input: unknown) {
  const parsed = milestone.safeParse(input);
  if (!parsed.success || !id.safeParse(courseId).success || (milestoneId !== undefined && !id.safeParse(milestoneId).success)) {
    return { ok: false };
  }
  const data = { ...parsed.data, dueAt: new Date(parsed.data.dueAt).toISOString() };
  const provider = getDataProvider();
  const saved = milestoneId === undefined
    ? await provider.createCourseMilestone(courseId, data)
    : await provider.updateCourseMilestone(courseId, milestoneId, data);
  if (saved) refreshCourse(courseId);
  return { ok: Boolean(saved) };
}

export async function deleteCourseMilestoneAction(courseId: string, milestoneId: string) {
  if (!id.safeParse(courseId).success || !id.safeParse(milestoneId).success) return { ok: false };
  const ok = await getDataProvider().deleteCourseMilestone(courseId, milestoneId);
  if (ok) refreshCourse(courseId);
  return { ok };
}
