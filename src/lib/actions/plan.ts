"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getDataProvider } from "@/lib/data-provider";
import type { PlanEntryStatus } from "@/lib/types";

const STATUSES: PlanEntryStatus[] = ["planned", "done", "missed"];
const id = z.string().trim().min(1).max(200);
const entrySchema = z.object({
  id: id.optional(),
  title: z.string().trim().min(1).max(120),
  date: z.iso.date(),
  activity: z.enum(["lesson", "flashcards", "quiz", "review"]),
  courseId: id.optional(),
  plannedMinutes: z.number().int().min(1).max(120),
  targetId: id.optional(),
});

export async function saveStudyPlanEntryAction(input: unknown): Promise<{ ok: boolean }> {
  const parsed = entrySchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const ok = await getDataProvider().saveStudyPlanEntry(parsed.data);
  if (ok) {
    revalidatePath("/plan");
    revalidatePath("/");
  }
  return { ok };
}

export async function setPlanEntryStatusAction(
  entryId: string,
  status: string,
): Promise<{ ok: boolean }> {
  if (!STATUSES.includes(status as PlanEntryStatus)) return { ok: false };
  await getDataProvider().setPlanEntryStatus(entryId, status as PlanEntryStatus);
  revalidatePath("/plan");
  revalidatePath("/");
  return { ok: true };
}
