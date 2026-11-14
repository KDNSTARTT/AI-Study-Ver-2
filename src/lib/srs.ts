// Simplified SM-2 (SuperMemo 2) review scheduler — pure functions only.

import type { SrsRating, SrsState } from "./types";

export function applyRating(
  state: SrsState,
  rating: SrsRating,
  now = new Date(),
): SrsState {
  let { ease, intervalDays, lapses } = state;
  switch (rating) {
    case "again":
      lapses += 1;
      ease = Math.max(1.3, ease - 0.2);
      // relearning card: due later the same day, never a past date
      intervalDays = 0;
      break;
    case "hard":
      ease = Math.max(1.3, ease - 0.15);
      intervalDays = Math.max(1, Math.round(intervalDays * 1.2));
      break;
    case "good":
      intervalDays = Math.max(1, Math.round(intervalDays * ease));
      break;
    case "easy":
      ease += 0.15;
      // Floor at 1 day: a first review starts from intervalDays 0, so
      // round(0 * …) stays 0 and the card would come back due the same
      // day — inverting Easy against Good/Hard (both floored at 1).
      intervalDays = Math.max(1, Math.round(intervalDays * ease * 1.3));
      break;
  }
  return {
    ease,
    intervalDays,
    dueAt: isoDatePlus(now, intervalDays),
    reps: state.reps + 1,
    lapses,
  };
}

/** Local-midnight ISO date (UTC timestamp) `days` after `now` (negative allowed). */
export function isoDatePlus(now: Date, days: number): string {
  const d = new Date(now);
  d.setDate(d.getDate() + days);
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}
