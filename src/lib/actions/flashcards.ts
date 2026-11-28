"use server";

import { revalidatePath } from "next/cache";

import { flashcardSchema } from "@/lib/ai/schemas";
import { getDataProvider } from "@/lib/data-provider";
import type { SrsRating } from "@/lib/types";

const RATINGS: SrsRating[] = ["again", "hard", "good", "easy"];

export async function rateFlashcardAction(
  cardId: string,
  rating: string,
): Promise<{ ok: boolean }> {
  if (!RATINGS.includes(rating as SrsRating)) return { ok: false };
  if (await getDataProvider().rateFlashcard(cardId, rating as SrsRating)) revalidatePath("/plan");
  return { ok: true };
}

export type UpdateFlashcardActionResult = { ok: true } | { ok: false; error: "unknown" };

type CardInput = { front: string; back: string; topic: string };

function parseCard(data: CardInput) {
  if (typeof data?.front !== "string" || typeof data?.back !== "string" || typeof data?.topic !== "string") return null;
  const parsed = flashcardSchema.safeParse({
    front: data.front.trim(),
    back: data.back.trim(),
    topic: data.topic.trim(),
  });
  return parsed.success ? parsed.data : null;
}

export async function createManualFlashcardAction(
  lessonId: string,
  data: CardInput,
): Promise<UpdateFlashcardActionResult> {
  const id = String(lessonId ?? "").trim();
  const card = parseCard(data);
  if (!id || !card) return { ok: false, error: "unknown" };

  try {
    await getDataProvider().createManualFlashcard(id, card);
  } catch {
    return { ok: false, error: "unknown" };
  }

  revalidatePath(`/lessons/${id}`);
  revalidatePath("/review/flashcards");
  return { ok: true };
}

/** Saves one card's edit; the provider flips an "ai" card to "ai_edited". */
export async function updateFlashcardAction(
  cardId: string,
  data: CardInput,
): Promise<UpdateFlashcardActionResult> {
  const id = String(cardId ?? "").trim();
  const card = parseCard(data);
  if (!id || !card) return { ok: false, error: "unknown" };

  try {
    await getDataProvider().updateFlashcard(id, card);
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
