import { describe, expect, it } from "vitest";

import {
  XP_PER_LEVEL,
  XP_PER_SESSION_KIND,
  dayIsoOf,
  deriveAchievements,
  levelFromXp,
  levelProgress,
  startOfLocalWeek,
  streakFromSessionDays,
  xpEventKey,
} from "./gamification";

/** Local-noon ISO for a calendar date (keeps the local day stable in any timezone). */
function iso(year: number, month: number, day: number): string {
  return new Date(year, month - 1, day, 12, 0).toISOString();
}

describe("XP rule table", () => {
  it("awards the confirmed XP per session kind", () => {
    expect(XP_PER_SESSION_KIND).toEqual({
      lesson: 10,
      flashcards: 30,
      quiz: 20,
      review: 10,
      minigame: 15,
    });
  });

  it("levels up every 500 XP", () => {
    expect(XP_PER_LEVEL).toBe(500);
  });
});

describe("levelFromXp", () => {
  it("starts at level 1 with zero XP", () => {
    expect(levelFromXp(0)).toBe(1);
  });

  it("stays in level 1 up to 499 XP", () => {
    expect(levelFromXp(1)).toBe(1);
    expect(levelFromXp(499)).toBe(1);
  });

  it("crosses into level 2 at exactly 500 XP", () => {
    expect(levelFromXp(500)).toBe(2);
    expect(levelFromXp(501)).toBe(2);
  });

  it("levels up once per full 500 XP", () => {
    expect(levelFromXp(1000)).toBe(3);
    expect(levelFromXp(2340)).toBe(5);
  });

  it("treats negative XP as zero (XP is never negative)", () => {
    expect(levelFromXp(-5)).toBe(1);
  });
});

describe("levelProgress", () => {
  it("shows zero progress at the start of level 1", () => {
    expect(levelProgress(0)).toEqual({ level: 1, xpIntoLevel: 0, xpForNextLevel: 500, pct: 0 });
  });

  it("counts only the XP inside the current level", () => {
    expect(levelProgress(2340)).toEqual({
      level: 5,
      xpIntoLevel: 340,
      xpForNextLevel: 500,
      pct: 68,
    });
  });

  it("wraps to zero progress exactly at a level boundary", () => {
    expect(levelProgress(500)).toEqual({ level: 2, xpIntoLevel: 0, xpForNextLevel: 500, pct: 0 });
  });
});

describe("startOfLocalWeek", () => {
  it("returns the same day at local midnight on a Sunday", () => {
    // 2025-01-05 is a Sunday.
    expect(startOfLocalWeek(new Date(2025, 0, 5, 15, 30)).getTime()).toBe(
      new Date(2025, 0, 5, 0, 0).getTime(),
    );
  });

  it("rolls a Wednesday back to its Sunday", () => {
    // 2025-01-08 is a Wednesday.
    expect(startOfLocalWeek(new Date(2025, 0, 8, 10, 0)).getTime()).toBe(
      new Date(2025, 0, 5, 0, 0).getTime(),
    );
  });

  it("rolls a Saturday back to the same week's Sunday", () => {
    // 2025-01-11 is a Saturday.
    expect(startOfLocalWeek(new Date(2025, 0, 11, 23, 0)).getTime()).toBe(
      new Date(2025, 0, 5, 0, 0).getTime(),
    );
  });
});

describe("streakFromSessionDays", () => {
  it("is zero with no sessions", () => {
    expect(streakFromSessionDays([], "2025-01-08")).toEqual({ current: 0, longest: 0 });
  });

  it("counts today alone", () => {
    expect(streakFromSessionDays(["2025-01-08"], "2025-01-08")).toEqual({
      current: 1,
      longest: 1,
    });
  });

  it("keeps a run that ended yesterday alive", () => {
    expect(streakFromSessionDays(["2025-01-07"], "2025-01-08")).toEqual({
      current: 1,
      longest: 1,
    });
  });

  it("breaks the run once the last session is two days old", () => {
    expect(streakFromSessionDays(["2025-01-06"], "2025-01-08")).toEqual({
      current: 0,
      longest: 1,
    });
  });

  it("counts back from today through consecutive days", () => {
    const days = ["2025-01-02", "2025-01-03", "2025-01-04", "2025-01-05", "2025-01-06", "2025-01-07", "2025-01-08"];
    expect(streakFromSessionDays(days, "2025-01-08")).toEqual({ current: 7, longest: 7 });
  });

  it("ends the current run at the first gap", () => {
    const days = ["2025-01-02", "2025-01-03", "2025-01-04", "2025-01-05", "2025-01-07", "2025-01-08"];
    expect(streakFromSessionDays(days, "2025-01-08")).toEqual({ current: 2, longest: 4 });
  });

  it("keeps the longest run even when it ended long ago", () => {
    const days = ["2025-01-01", "2025-01-02", "2025-01-03", "2025-01-04", "2025-01-05"];
    expect(streakFromSessionDays(days, "2025-01-20")).toEqual({ current: 0, longest: 5 });
  });

  it("accepts unsorted input and ignores duplicate days", () => {
    const days = ["2025-01-08", "2025-01-06", "2025-01-08", "2025-01-07", "2025-01-06"];
    expect(streakFromSessionDays(days, "2025-01-08")).toEqual({ current: 3, longest: 3 });
  });
});

describe("dayIsoOf", () => {
  it("formats an ISO timestamp as its local calendar day", () => {
    expect(dayIsoOf(new Date(2025, 0, 8, 12, 0).toISOString())).toBe("2025-01-08");
  });

  it("keeps a late-evening timestamp on its own local day", () => {
    expect(dayIsoOf(new Date(2025, 0, 8, 23, 30).toISOString())).toBe("2025-01-08");
  });
});

describe("xpEventKey", () => {
  it("keys one award to one recorded session", () => {
    expect(xpEventKey("s3")).toBe("session:s3");
  });
});

describe("deriveAchievements", () => {
  const locked = (id: string) => ({ id, unlockedAt: null });

  it("locks every achievement for a brand-new user", () => {
    expect(deriveAchievements({ sessions: [], quizAttempts: [], ledger: [] })).toEqual([
      locked("first-session"),
      locked("first-quiz"),
      locked("quiz-10"),
      locked("streak-3"),
      locked("streak-7"),
      locked("level-2"),
      locked("hours-10"),
    ]);
  });

  it("unlocks first-session and first-quiz at their earliest rows", () => {
    const result = deriveAchievements({
      sessions: [
        { startedAt: iso(2025, 1, 8), minutes: 10 },
        { startedAt: iso(2025, 1, 5), minutes: 20 },
      ],
      quizAttempts: [{ completedAt: iso(2025, 1, 7) }],
      ledger: [],
    });
    expect(result.find((a) => a.id === "first-session")?.unlockedAt).toBe(iso(2025, 1, 5));
    expect(result.find((a) => a.id === "first-quiz")?.unlockedAt).toBe(iso(2025, 1, 7));
  });

  it("unlocks quiz-10 on the tenth attempt, not before", () => {
    const nine = Array.from({ length: 9 }, (_, i) => ({ completedAt: iso(2025, 1, i + 1) }));
    const lockedAtNine = deriveAchievements({ sessions: [], quizAttempts: nine, ledger: [] });
    expect(lockedAtNine.find((a) => a.id === "quiz-10")?.unlockedAt).toBeNull();

    const tenth = [...nine, { completedAt: iso(2025, 1, 10) }];
    const unlocked = deriveAchievements({ sessions: [], quizAttempts: tenth, ledger: [] });
    expect(unlocked.find((a) => a.id === "quiz-10")?.unlockedAt).toBe(iso(2025, 1, 10));
  });

  it("unlocks streak badges on the day their run completes", () => {
    const threeDays = [
      { startedAt: iso(2025, 1, 3), minutes: 15 },
      { startedAt: iso(2025, 1, 4), minutes: 15 },
      { startedAt: iso(2025, 1, 5), minutes: 15 },
    ];
    const result = deriveAchievements({ sessions: threeDays, quizAttempts: [], ledger: [] });
    expect(result.find((a) => a.id === "streak-3")?.unlockedAt).toBe(iso(2025, 1, 5));
    expect(result.find((a) => a.id === "streak-7")?.unlockedAt).toBeNull();

    const sevenDays = [
      ...threeDays,
      { startedAt: iso(2025, 1, 6), minutes: 15 },
      { startedAt: iso(2025, 1, 7), minutes: 15 },
      { startedAt: iso(2025, 1, 8), minutes: 15 },
      { startedAt: iso(2025, 1, 9), minutes: 15 },
    ];
    const extended = deriveAchievements({ sessions: sevenDays, quizAttempts: [], ledger: [] });
    // The 3-run completed earlier; the 7-run completes on the seventh day.
    expect(extended.find((a) => a.id === "streak-3")?.unlockedAt).toBe(iso(2025, 1, 5));
    expect(extended.find((a) => a.id === "streak-7")?.unlockedAt).toBe(iso(2025, 1, 9));
  });

  it("unlocks level-2 at the ledger row that crosses 500 XP", () => {
    const ledger = [
      { amount: 20, awardedAt: iso(2025, 1, 2) },
      { amount: 30, awardedAt: iso(2025, 1, 3) },
      { amount: 100, awardedAt: iso(2025, 1, 4) },
      { amount: 400, awardedAt: iso(2025, 1, 5) },
    ];
    const result = deriveAchievements({ sessions: [], quizAttempts: [], ledger });
    expect(result.find((a) => a.id === "level-2")?.unlockedAt).toBe(iso(2025, 1, 5));

    const exact = [
      { amount: 250, awardedAt: iso(2025, 1, 2) },
      { amount: 250, awardedAt: iso(2025, 1, 3) },
    ];
    const exactResult = deriveAchievements({ sessions: [], quizAttempts: [], ledger: exact });
    expect(exactResult.find((a) => a.id === "level-2")?.unlockedAt).toBe(iso(2025, 1, 3));
  });

  it("unlocks hours-10 at the session that crosses 600 minutes", () => {
    const sessions = [
      { startedAt: iso(2025, 1, 2), minutes: 300 },
      { startedAt: iso(2025, 1, 3), minutes: 200 },
      { startedAt: iso(2025, 1, 4), minutes: 150 },
    ];
    const result = deriveAchievements({ sessions, quizAttempts: [], ledger: [] });
    expect(result.find((a) => a.id === "hours-10")?.unlockedAt).toBe(iso(2025, 1, 4));

    const short = sessions.slice(0, 2);
    const shortResult = deriveAchievements({ sessions: short, quizAttempts: [], ledger: [] });
    expect(shortResult.find((a) => a.id === "hours-10")?.unlockedAt).toBeNull();
  });
});
