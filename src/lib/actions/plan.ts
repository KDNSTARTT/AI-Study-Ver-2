"use server";

import { revalidatePath } from "next/cache";

import { getDataProvider } from "@/lib/data-provider";
import type { PlanEntryStatus } from "@/lib/types";

const STATUSES: PlanEntryStatus[] = ["planned", "done", "missed"];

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
