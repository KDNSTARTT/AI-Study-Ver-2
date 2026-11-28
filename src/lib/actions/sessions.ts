"use server";

import { revalidatePath } from "next/cache";

import { getDataProvider } from "@/lib/data-provider";
import { xpEventKey } from "@/lib/gamification";
import type { SessionKind } from "@/lib/types";

const KINDS: SessionKind[] = ["lesson", "flashcards", "quiz", "review", "minigame"];

/**
 * Records one client-measured study session and awards its XP (every session
 * kind has an XP rule; one recorded session awards exactly once). The provider
 * clamps minutes server-side; the client clock is never trusted for anything
 * but the elapsed duration.
 */
export async function recordStudySessionAction(
  kind: string,
  elapsedMs: number,
  courseId?: string,
  lessonId?: string,
): Promise<{ ok: boolean }> {
  const safeKind = KINDS.includes(kind as SessionKind) ? (kind as SessionKind) : null;
  const elapsed = Number(elapsedMs);
  if (!safeKind || !Number.isFinite(elapsed) || elapsed <= 0) return { ok: false };
  try {
    const provider = getDataProvider();
    const session = await provider.recordStudySession({
      kind: safeKind,
      elapsedMs: elapsed,
      courseId: courseId?.trim() || undefined,
      ...(safeKind === "lesson" && typeof lessonId === "string" && lessonId.trim()
        ? { lessonId: lessonId.trim() }
        : {}),
    });
    try {
      await provider.awardXp({ source: safeKind, eventKey: xpEventKey(session.id) });
    } catch (error) {
      // The session is already recorded; a failed award must never block studying.
      const message = error instanceof Error ? error.message : String(error);
      console.error(
        `[recordStudySessionAction] XP award failed for session ${session.id}: ${message}`,
      );
    }
  } catch {
    return { ok: false };
  }
  revalidatePath("/progress");
  if (safeKind === "lesson" && lessonId) revalidatePath("/plan");
  revalidatePath("/");
  return { ok: true };
}
