"use server";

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
