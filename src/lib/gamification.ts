import type { SessionKind, XpSource } from "./types";

/**
 * The gamification rule set (pure, no I/O): XP per event, the level curve,
 * streaks from recorded session days, and derived achievements. Everything
 * here reads rows the app already recorded — XP, streak, level and
 * achievements only ever move through real study activity.
 */

/**
 * XP awarded for one recorded study session, per session kind (the values the
 * user confirmed on 2026-10-05). Note: "flashcards" has no live writer yet —
 * the flashcard review flow records "review" — and "minigame" activates with
 * Task 5; both entries stay in the table so an award can never read undefined.
 */
export const XP_PER_SESSION_KIND: Record<SessionKind, number> = {
  lesson: 10,
  flashcards: 30,
  quiz: 20,
  review: 10,
  minigame: 15,
};

/**
 * XP per ledger source: the session table plus the phase 9c amendment (the
 * ONLY XP-principle exception) — an accepted shared-library upload awards
 * +10, capped at 3 per local day in the provider (plan decision 2026-10-31).
 * The xp_ledger CHECKs mirror this table; changing one is a product change
 * that needs a matching schema edit.
 */
export const XP_PER_SOURCE: Record<XpSource, number> = {
  ...XP_PER_SESSION_KIND,
  library_upload: 10,
};

/** XP span of one level: level = 1 + floor(xp / 500). */
export const XP_PER_LEVEL = 500;

export function levelFromXp(xp: number): number {
  return 1 + Math.floor(Math.max(0, xp) / XP_PER_LEVEL);
}

export interface LevelProgress {
  level: number;
  /** XP accumulated inside the current level (what the Progress block shows). */
  xpIntoLevel: number;
  /** XP span of one level, for progress-to-next templates. */
  xpForNextLevel: number;
  pct: number;
}

export function levelProgress(xp: number): LevelProgress {
  const safe = Math.max(0, xp);
  const xpIntoLevel = safe % XP_PER_LEVEL;
  return {
    level: levelFromXp(safe),
    xpIntoLevel,
    xpForNextLevel: XP_PER_LEVEL,
    pct: Math.round((xpIntoLevel / XP_PER_LEVEL) * 100),
  };
}

/** Local midnight of the week's Sunday — the VN convention the XP week uses. */
export function startOfLocalWeek(now: Date): Date {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - d.getDay());
  return d;
}

/** Local calendar day (YYYY-MM-DD) of an ISO timestamp. */
export function dayIsoOf(timestamp: string): string {
  const d = new Date(timestamp);
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** Milliseconds in a UTC-anchored day, for day arithmetic on day keys. */
const DAY_MS = 86_400_000;

/** Parses a YYYY-MM-DD day key at UTC noon — offset-safe, no DST in UTC. */
function parseDay(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return Date.UTC(y, m - 1, d, 12);
}

export interface Streak {
  current: number;
  longest: number;
}

/**
 * Streaks over distinct local session days (YYYY-MM-DD strings, any order,
 * duplicates allowed). The current streak is the run ending today; a run
 * ending yesterday still counts (it breaks only when today ends without a
 * session). The longest streak is the longest run the history ever had.
 */
export function streakFromSessionDays(days: string[], today: string): Streak {
  const unique = [...new Set(days)].sort();
  if (unique.length === 0) return { current: 0, longest: 0 };

  let longest = 0;
  let run = 0;
  let previous: number | null = null;
  for (const day of unique) {
    const time = parseDay(day);
    run = previous !== null && time - previous === DAY_MS ? run + 1 : 1;
    previous = time;
    if (run > longest) longest = run;
  }

  const todayTime = parseDay(today);
  const last = parseDay(unique[unique.length - 1]);
  const anchor = last === todayTime ? todayTime : last === todayTime - DAY_MS ? last : null;
  let current = 0;
  if (anchor !== null) {
    // Walk back from the anchor day, one consecutive day at a time.
    current = 1;
    let expected = anchor - DAY_MS;
    for (let i = unique.length - 2; i >= 0 && parseDay(unique[i]) === expected; i -= 1) {
      current += 1;
      expected -= DAY_MS;
    }
  }
  return { current, longest };
}

/** The ledger guard key of one award: one recorded session awards once. */
export function xpEventKey(sessionId: string): string {
  return `session:${sessionId}`;
}

// ---------- achievements (derived, never stored) ----------

export type AchievementId =
  | "first-session"
  | "first-quiz"
  | "quiz-10"
  | "streak-3"
  | "streak-7"
  | "level-2"
  | "hours-10";

export interface Achievement {
  id: AchievementId;
  /** ISO timestamp of the row that satisfied the predicate; null = locked. */
  unlockedAt: string | null;
}

const QUIZ_ATTEMPTS_FOR_BADGE = 10;
const XP_FOR_LEVEL_BADGE = 500;
const MINUTES_FOR_HOURS_BADGE = 600;
const STREAK_BADGE_DAYS = [3, 7];

export interface AchievementInput {
  sessions: Array<{ startedAt: string; minutes: number }>;
  quizAttempts: Array<{ completedAt: string }>;
  ledger: Array<{ amount: number; awardedAt: string }>;
}

function byTime<T>(key: keyof T) {
  return (a: T, b: T) => Date.parse(String(a[key])) - Date.parse(String(b[key]));
}

/**
 * Derives every achievement's unlock date from the rows the app already
 * recorded — no achievements table, the unlock date is the row that first
 * satisfied the predicate.
 */
export function deriveAchievements(input: AchievementInput): Achievement[] {
  const sessions = [...input.sessions].sort(byTime<{ startedAt: string; minutes: number }>("startedAt"));
  const attempts = [...input.quizAttempts].sort(byTime<{ completedAt: string }>("completedAt"));
  const ledger = [...input.ledger].sort(byTime<{ amount: number; awardedAt: string }>("awardedAt"));
  const days = sessions.map((s) => dayIsoOf(s.startedAt));

  const streakUnlocks = new Map<number, string>();
  let run = 0;
  for (let i = 0; i < days.length; i += 1) {
    const time = parseDay(days[i]);
    const prevTime = i > 0 ? parseDay(days[i - 1]) : null;
    // Sorted days, duplicates adjacent: a repeated day neither extends nor
    // restarts the run.
    if (prevTime === null) {
      run = 1;
    } else if (time > prevTime) {
      run = time - prevTime === DAY_MS ? run + 1 : 1;
    }
    for (const target of STREAK_BADGE_DAYS) {
      if (run === target && !streakUnlocks.has(target)) {
        streakUnlocks.set(target, sessions[i].startedAt);
      }
    }
  }

  let xpSum = 0;
  const xpUnlock = ledger.find((row) => {
    xpSum += row.amount;
    return xpSum >= XP_FOR_LEVEL_BADGE;
  });

  let minutesSum = 0;
  const hoursUnlock = sessions.find((session) => {
    minutesSum += session.minutes;
    return minutesSum >= MINUTES_FOR_HOURS_BADGE;
  });

  return [
    { id: "first-session", unlockedAt: sessions[0]?.startedAt ?? null },
    { id: "first-quiz", unlockedAt: attempts[0]?.completedAt ?? null },
    {
      id: "quiz-10",
      unlockedAt:
        attempts.length >= QUIZ_ATTEMPTS_FOR_BADGE
          ? attempts[QUIZ_ATTEMPTS_FOR_BADGE - 1].completedAt
          : null,
    },
    { id: "streak-3", unlockedAt: streakUnlocks.get(3) ?? null },
    { id: "streak-7", unlockedAt: streakUnlocks.get(7) ?? null },
    { id: "level-2", unlockedAt: xpUnlock?.awardedAt ?? null },
    { id: "hours-10", unlockedAt: hoursUnlock?.startedAt ?? null },
  ];
}
