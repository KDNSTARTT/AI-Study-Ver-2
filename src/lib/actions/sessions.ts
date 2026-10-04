"use server";

import { revalidatePath } from "next/cache";

import { getDataProvider } from "@/lib/data-provider";
import type { SessionKind } from "@/lib/types";

const KINDS: SessionKind[] = ["lesson", "flashcards", "quiz", "review", "minigame"];

/**
 * Records one client-measured study session (the review queue completion is
 * the only caller today). The provider clamps minutes server-side; the client
 * clock is never trusted for anything but the elapsed duration.
 */
export async function recordStudySessionAction(
  kind: string,
  elapsedMs: number,
  courseId?: string,
): Promise<{ ok: boolean }> {
  const safeKind = KINDS.includes(kind as SessionKind) ? (kind as SessionKind) : null;
  const elapsed = Number(elapsedMs);
  if (!safeKind || !Number.isFinite(elapsed) || elapsed <= 0) return { ok: false };
  try {
    await getDataProvider().recordStudySession({
      kind: safeKind,
      elapsedMs: elapsed,
      courseId: courseId?.trim() || undefined,
    });
  } catch {
    return { ok: false };
  }
  revalidatePath("/progress");
  revalidatePath("/");
  return { ok: true };
}
