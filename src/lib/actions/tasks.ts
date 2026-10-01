"use server";

import { revalidatePath } from "next/cache";

import { getDataProvider } from "@/lib/data-provider";
import type { TaskStatus } from "@/lib/types";

const STATUSES: TaskStatus[] = ["todo", "in_progress", "done"];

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
