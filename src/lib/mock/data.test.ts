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

// The mock profile is derived from its own recorded rows (sessions + XP
// ledger), never canned: after a quiz and a review the displayed XP must be a
// number that actually moved.
describe("mock gamification parity", () => {
  it("derives the profile XP and streak from the demo sessions and ledger, not a canned value", async () => {
    const profile = await mockDataProvider.getProfile();

    // The old canned profile said xp 2340, streak 6/21.
    expect(profile.xp).not.toBe(2340);
    expect(profile.streakCurrent).not.toBe(6);
    // The demo world has one session per day for the last 7 days: a 7-day
    // streak, one XP rule amount per session.
    expect(profile.streakCurrent).toBe(7);
    expect(profile.streakLongest).toBe(7);
    expect(profile.xp).toBe(10 + 30 + 20 + 10 + 10 + 15 + 30);
  });

  it("moves the XP total after a quiz and a review, awarding each session once", async () => {
    const before = (await mockDataProvider.getProfile()).xp;

    const quiz = await mockDataProvider.recordStudySession({ kind: "quiz", elapsedMs: 10 * 60_000 });
    await mockDataProvider.awardXp({ source: "quiz", eventKey: `session:${quiz.id}` });
    const afterQuiz = (await mockDataProvider.getProfile()).xp;
    expect(afterQuiz).toBe(before + 20);

    const review = await mockDataProvider.recordStudySession({ kind: "review", elapsedMs: 5 * 60_000 });
    await mockDataProvider.awardXp({ source: "review", eventKey: `session:${review.id}` });
    const afterReview = (await mockDataProvider.getProfile()).xp;
    expect(afterReview).toBe(afterQuiz + 10);

    // Re-awarding the same event must not add a second award.
    await mockDataProvider.awardXp({ source: "review", eventKey: `session:${review.id}` });
    expect((await mockDataProvider.getProfile()).xp).toBe(afterReview);
  });

  it("derives achievements from the demo rows", async () => {
    const achievements = await mockDataProvider.getAchievements();

    // The demo world studies the last 7 days straight: the first-session and
    // streak badges unlock, the quiz-count badge stays locked.
    expect(achievements.find((a) => a.id === "first-session")?.unlockedAt).toBeTruthy();
    expect(achievements.find((a) => a.id === "streak-3")?.unlockedAt).toBeTruthy();
    expect(achievements.find((a) => a.id === "streak-7")?.unlockedAt).toBeTruthy();
    expect(achievements.find((a) => a.id === "quiz-10")?.unlockedAt).toBeNull();
  });

  it("counts lessons completed from the demo lesson sessions", async () => {
    const progress = await mockDataProvider.getProgress();

    // The demo world has two kind "lesson" sessions; the quiz/review sessions
    // this suite records elsewhere must not change that count.
    expect(progress.totals.lessonsCompleted).toBe(2);
  });
});
