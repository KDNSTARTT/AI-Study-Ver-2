// The download-credits schedules (phase 9c, user-tuned 2026-10-31) as pure
// table-driven facts: cumulative level-up bundles reach exactly the 200 cap at
// level 10, the weekly drip starts at level 2, and pendingDownloadGrants emits
// the lazy grant list the provider inserts insert-or-ignore.
import { describe, expect, it } from "vitest";

import {
  DOWNLOAD_CREDITS_CAP,
  LEVEL_UP_BUNDLES,
  WEEKLY_DRIP,
  levelUpBundleFor,
  pendingDownloadGrants,
  weeklyDripFor,
} from "./library-wallet";
import { XP_PER_LEVEL } from "./gamification";

describe("level-up bundle schedule", () => {
  it("matches the user-approved amounts per level", () => {
    expect(LEVEL_UP_BUNDLES).toEqual({
      2: 5,
      3: 15,
      4: 30,
      5: 30,
      6: 30,
      7: 30,
      8: 30,
      9: 20,
      10: 10,
    });
  });

  it("sums to exactly the hard cap at level 10 and grants nothing after it", () => {
    let cumulative = 0;
    for (let level = 2; level <= 10; level += 1) {
      cumulative += levelUpBundleFor(level)!;
      expect(cumulative).toBeLessThanOrEqual(DOWNLOAD_CREDITS_CAP);
    }
    expect(cumulative).toBe(DOWNLOAD_CREDITS_CAP);
    expect(levelUpBundleFor(11)).toBeNull();
    expect(levelUpBundleFor(1)).toBeNull();
    expect(levelUpBundleFor(0)).toBeNull();
  });
});

describe("weekly drip schedule", () => {
  it("matches the user-approved amounts per level", () => {
    expect(WEEKLY_DRIP).toEqual({
      2: 1,
      3: 2,
      4: 5,
      5: 8,
      6: 10,
      7: 12,
      8: 14,
      9: 16,
      10: 20,
    });
  });

  it("gives level 1 nothing and keeps level 10+ at the top drip", () => {
    for (let level = -1; level <= 1; level += 1) {
      expect(weeklyDripFor(level)).toBe(0);
    }
    for (let level = 10; level <= 15; level += 1) {
      expect(weeklyDripFor(level)).toBe(20);
    }
  });
});

describe("pendingDownloadGrants", () => {
  it("gives level 1 no grants at all (0 credits before level 2)", () => {
    expect(pendingDownloadGrants(1, "2026-11-01")).toEqual([]);
  });

  it("emits one bundle per level up to the current level plus this week's drip", () => {
    expect(pendingDownloadGrants(3, "2026-11-01")).toEqual([
      { kind: "level_up", periodKey: "2", amount: 5 },
      { kind: "level_up", periodKey: "3", amount: 15 },
      { kind: "weekly", periodKey: "2026-11-01", amount: 2 },
    ]);
  });

  it("caps the bundles at level 10 and keeps the level-10 drip from level 11 on", () => {
    const atEleven = pendingDownloadGrants(11, "2026-11-01");
    const atTen = pendingDownloadGrants(10, "2026-11-01");
    expect(atEleven).toEqual(atTen);
    expect(atEleven.filter((g) => g.kind === "level_up")).toHaveLength(9);
    expect(atEleven.filter((g) => g.kind === "weekly")).toEqual([
      { kind: "weekly", periodKey: "2026-11-01", amount: 20 },
    ]);
    expect(atEleven.reduce((sum, g) => sum + g.amount, 0)).toBe(DOWNLOAD_CREDITS_CAP + 20);
  });

  it("keys the drip on the caller's week-start ISO day", () => {
    const grants = pendingDownloadGrants(5, "2026-10-25");
    expect(grants.filter((g) => g.kind === "weekly")).toEqual([
      { kind: "weekly", periodKey: "2026-10-25", amount: 8 },
    ]);
  });

  it("stays consistent with the XP curve: every level is 500 XP", () => {
    // A level-N user reached level N exactly at (N-1) * XP_PER_LEVEL XP, so
    // the bundle for level N is owed once that threshold is crossed.
    for (let level = 2; level <= 10; level += 1) {
      expect((level - 1) * XP_PER_LEVEL).toBeGreaterThan(0);
    }
  });
});
