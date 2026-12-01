"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getDataProvider } from "@/lib/data-provider";
import type { TaskInput, TaskStatus } from "@/lib/types";

const STATUSES: TaskStatus[] = ["todo", "in_progress", "done"];
const id = z.string().trim().min(1).max(200);
const taskSchema = z.object({
  id: id.optional(),
  title: z.string().trim().min(1).max(120),
  deadline: z.iso.date(),
  courseId: id.optional(),
  priority: z.number().int().min(1).max(5),
  difficulty: z.number().int().min(1).max(5),
  estimatedMinutes: z.number().int().min(1),
});

export async function saveTaskAction(input: unknown): Promise<{ ok: boolean }> {
  const parsed = taskSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const ok = await getDataProvider().saveTask(parsed.data satisfies TaskInput);
  if (ok) {
    revalidatePath("/tasks");
    revalidatePath("/");
  }
  return { ok };
}

export async function deleteTaskAction(taskId: string): Promise<{ ok: boolean }> {
  const parsed = id.safeParse(taskId);
  if (!parsed.success) return { ok: false };
  const ok = await getDataProvider().deleteTask(parsed.data);
  if (ok) {
    revalidatePath("/tasks");
    revalidatePath("/");
  }
  return { ok };
}

export async function setTaskStatusAction(
  taskId: string,
  status: string,
): Promise<{ ok: boolean }> {
  if (!STATUSES.includes(status as TaskStatus)) return { ok: false };
  await getDataProvider().setTaskStatus(taskId, status as TaskStatus);
  revalidatePath("/tasks");
  revalidatePath("/");
  return { ok: true };
}
