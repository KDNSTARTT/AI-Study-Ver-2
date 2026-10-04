// Guards the mock review suggestions against drifting from the real provider
// and from the product spec (§12 Review lists: due cards, weak topics,
// wrongly-answered questions, stale content, exam-related knowledge — no
// task-based suggestion). A drift here is invisible in unit tests because the
// mock is demo data, but it makes the mock demo lie about real behavior.
import { describe, expect, it } from "vitest";

import { mockDataProvider } from "./data";

describe("mock review suggestions parity", () => {
  it("emits the same kinds the real provider can emit, and no task suggestion", async () => {
    const suggestions = await mockDataProvider.getReviewSuggestions();
    const kinds = suggestions.map((s) => s.kind);

    // spec §12 has no task-based review suggestion; the real provider never emits it
    expect(kinds).not.toContain("task");
    // the stale branch must be walkable in mock mode, like it is in real mode
    expect(kinds).toContain("stale");
    expect(new Set(kinds)).toEqual(
      new Set(["gap", "due_cards", "retake_quiz", "stale"]),
    );
  });

  it("gives every suggestion the values its catalog templates interpolate", async () => {
    const suggestions = await mockDataProvider.getReviewSuggestions();
    const byKind = Object.fromEntries(suggestions.map((s) => [s.kind, s.values]));

    expect(byKind.gap).toMatchObject({ topic: expect.any(String), pct: expect.any(Number), severity: expect.any(String), course: expect.any(String) });
    expect(byKind.due_cards).toMatchObject({ count: expect.any(Number), course: expect.any(String) });
    expect(byKind.retake_quiz).toMatchObject({ quizTitle: expect.any(String), pct: expect.any(Number), course: expect.any(String) });
    expect(byKind.stale).toMatchObject({ quizTitle: expect.any(String), count: expect.any(Number), course: expect.any(String) });
  });
});
