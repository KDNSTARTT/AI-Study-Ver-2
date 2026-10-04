"use server";

import { revalidatePath } from "next/cache";

import { getDataProvider } from "@/lib/data-provider";
import type { GapStatus } from "@/lib/types";

const STATUSES: GapStatus[] = ["open", "mastered"];

export async function setGapStatusAction(
  gapId: string,
  status: string,
): Promise<{ ok: boolean }> {
  const id = String(gapId ?? "").trim();
  if (!id || !STATUSES.includes(status as GapStatus)) return { ok: false };
  await getDataProvider().setGapStatus(id, status as GapStatus);
  revalidatePath("/review");
  revalidatePath("/progress");
  return { ok: true };
}
