"use server";

import { revalidatePath } from "next/cache";

import { getDataProvider } from "@/lib/data-provider";
import type { SrsRating } from "@/lib/types";

const RATINGS: SrsRating[] = ["again", "hard", "good", "easy"];

export async function rateFlashcardAction(
  cardId: string,
  rating: string,
): Promise<{ ok: boolean }> {
  if (!RATINGS.includes(rating as SrsRating)) return { ok: false };
  await getDataProvider().rateFlashcard(cardId, rating as SrsRating);
  return { ok: true };
}

export type UpdateFlashcardActionResult = { ok: true } | { ok: false; error: "unknown" };

/** Saves one card's edit; the provider flips an "ai" card to "ai_edited". */
export async function updateFlashcardAction(
  cardId: string,
  data: { front: string; back: string; topic: string },
): Promise<UpdateFlashcardActionResult> {
  const id = String(cardId ?? "").trim();
  const front = String(data?.front ?? "").trim();
  const back = String(data?.back ?? "").trim();
  if (!id || !front || !back) return { ok: false, error: "unknown" };

  try {
    await getDataProvider().updateFlashcard(id, {
      front,
      back,
      topic: String(data?.topic ?? "").trim(),
    });
  } catch {
    return { ok: false, error: "unknown" };
  }

  revalidatePath("/review/flashcards");
  return { ok: true };
}

export type DeleteFlashcardActionResult = { ok: true } | { ok: false; error: "unknown" };

export async function deleteFlashcardAction(cardId: string): Promise<DeleteFlashcardActionResult> {
  const id = String(cardId ?? "").trim();
  if (!id) return { ok: false, error: "unknown" };

  try {
    await getDataProvider().deleteFlashcard(id);
  } catch {
    return { ok: false, error: "unknown" };
  }

  revalidatePath("/review/flashcards");
  return { ok: true };
}
