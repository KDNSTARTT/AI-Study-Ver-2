import { describe, expect, it } from "vitest";

import { applyRating } from "./srs";
import type { SrsState } from "./types";

const NOW = new Date(2025, 0, 8, 10, 0); // Wed 2025-01-08 10:00 local

function fresh(): SrsState {
  return { ease: 2.5, intervalDays: 0, dueAt: "2025-01-08T00:00:00.000Z", reps: 0, lapses: 0 };
}

/** dueAt semantics: local midnight of the target calendar day. */
function expectDueAt(iso: string, y: number, m: number, d: number) {
  const due = new Date(iso);
  expect(due.getFullYear()).toBe(y);
  expect(due.getMonth()).toBe(m);
  expect(due.getDate()).toBe(d);
  expect(due.getHours()).toBe(0);
  expect(due.getMinutes()).toBe(0);
}

describe("applyRating — SM-2 progression per rating", () => {
  it("first 'good' graduate from 0 → 1 day", () => {
    const next = applyRating(fresh(), "good", NOW);
    expect(next.intervalDays).toBe(1);
    expect(next.reps).toBe(1);
    expect(next.lapses).toBe(0);
    expect(next.ease).toBe(2.5);
    expectDueAt(next.dueAt, 2025, 0, 9);
  });

  it("subsequent 'good' multiplies interval by ease (rounds)", () => {
    const once = applyRating(fresh(), "good", NOW);
    const twice = applyRating(once, "good", NOW); // 1 * 2.5 = 2.5 → 3
    expect(twice.intervalDays).toBe(3);
    expectDueAt(twice.dueAt, 2025, 0, 11);
  });

  it("'easy' bumps ease and multiplies by 1.3", () => {
    const once = applyRating(fresh(), "good", NOW); // 1 day, ease 2.5
    const easy = applyRating(once, "easy", NOW); // 1 * (2.65 * 1.3) = 3.445 → 3
    expect(easy.ease).toBe(2.65);
    expect(easy.intervalDays).toBe(3);
  });

  it("first 'easy' graduates like 'good': floor 1 day, not due again today", () => {
    // Round(0 * 2.65 * 1.3) is 0 — without the floor a brand-new card rated
    // Easy stays due the same day, inverting Easy against Good (1 day).
    const easy = applyRating(fresh(), "easy", NOW);
    expect(easy.ease).toBe(2.65);
    expect(easy.intervalDays).toBe(1);
    expectDueAt(easy.dueAt, 2025, 0, 9);
  });

  it("'hard' shrinks ease by 0.15, floor 1.3, and grows interval by 1.2", () => {
    const once = applyRating(fresh(), "good", NOW); // 1 day
    const hard = applyRating(once, "hard", NOW); // 1 * 1.2 = 1.2 → 1
    expect(hard.ease).toBe(2.35);
    expect(hard.intervalDays).toBe(1);
  });

  it("'again' is relearning: lapses+1, ease floor 1.3, due same day, interval reset", () => {
    const learned = applyRating(fresh(), "good", NOW); // 1 day, reps 1
    const again = applyRating(learned, "again", NOW);
    expect(again.lapses).toBe(1);
    expect(again.intervalDays).toBe(0);
    expectDueAt(again.dueAt, 2025, 0, 8);
    expect(again.reps).toBe(2);
  });

  it("ease never drops below 1.3", () => {
    let s = fresh();
    for (let i = 0; i < 10; i += 1) s = applyRating(s, "again", NOW);
    expect(s.ease).toBe(1.3);
    expect(s.lapses).toBe(10);
  });

  it("pure function — input state is not mutated", () => {
    const s = fresh();
    applyRating(s, "good", NOW);
    expect(s).toEqual(fresh());
  });
});
