// The download-credits wallet schedules (phase 9c, user-tuned 2026-10-31),
// pure and provider-agnostic: both the D1 provider and the mock backend walk
// the same tables so the two backends cannot drift. The clamp rule (plan
// audit finding 3) lives in the provider — it needs the live balance — but
// its inputs (the candidate list and the cap) come from here.

/** Hard cap on the wallet balance; level ≥ 11 grants nothing more. */
export const DOWNLOAD_CREDITS_CAP = 200;

/**
 * Level-up credit bundles keyed by the level that reaches them. Cumulative:
 * 5 / 20 / 50 / 80 / 110 / 140 / 170 / 190 / 200 — exactly DOWNLOAD_CREDITS_CAP
 * at level 10. The grant's period_key is String(level).
 */
export const LEVEL_UP_BUNDLES: Readonly<Record<number, number>> = {
  2: 5,
  3: 15,
  4: 30,
  5: 30,
  6: 30,
  7: 30,
  8: 30,
  9: 20,
  10: 10,
};

/** The bundle for reaching `level`, or null outside 2..10 (level ≥ 11 grants nothing more). */
export function levelUpBundleFor(level: number): number | null {
  return LEVEL_UP_BUNDLES[level] ?? null;
}

/**
 * Weekly credit drip keyed by level. Level 1 has no drip (nobody downloads
 * before level 2); level ≥ 10 stays at 20 — the same table serves every
 * higher level.
 */
export const WEEKLY_DRIP: Readonly<Record<number, number>> = {
  2: 1,
  3: 2,
  4: 5,
  5: 8,
  6: 10,
  7: 12,
  8: 14,
  9: 16,
  10: 20,
};

/** This week's drip amount at `level`; 0 below level 2, the level-10 amount from level 10 up. */
export function weeklyDripFor(level: number): number {
  if (level < 2) return 0;
  return WEEKLY_DRIP[Math.min(level, 10)];
}

export interface LibraryGrantCandidate {
  kind: "level_up" | "weekly";
  /** the grant period: the level number ('2'..'10') or the local week-start day (YYYY-MM-DD) */
  periodKey: string;
  amount: number;
}

/**
 * The lazy grant list for one wallet access: level-up bundles for EVERY
 * level ≤ current (missed bundles are owed — only weeks are not back-filled)
 * ascending, then the current week's drip keyed on `weekStartIso`. Level 1
 * emits nothing; level ≥ 11 emits the same list as level 10 (idempotent
 * re-checks are the design — the UNIQUE(user_id, kind, period_key) index
 * makes re-inserting a no-op).
 */
export function pendingDownloadGrants(level: number, weekStartIso: string): LibraryGrantCandidate[] {
  const pending: LibraryGrantCandidate[] = [];
  const top = Math.min(level, 10);
  for (let granted = 2; granted <= top; granted += 1) {
    pending.push({ kind: "level_up", periodKey: String(granted), amount: LEVEL_UP_BUNDLES[granted] });
  }
  const drip = weeklyDripFor(level);
  if (drip > 0) {
    pending.push({ kind: "weekly", periodKey: weekStartIso, amount: drip });
  }
  return pending;
}

export class LibraryDuplicateError extends Error {
  constructor() {
    super("A library document already has this file hash");
    this.name = "LibraryDuplicateError";
  }
}
