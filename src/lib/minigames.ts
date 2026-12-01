import type { QuizQuestion } from "./types";

/**
 * Pure round-building, shuffling and scoring for the Mini Games. Every game
 * round is built from recorded study content (due flashcards, quiz questions)
 * and a finished round records one "minigame" study session that awards its
 * XP through the same award path as everything else.
 */

/** `?course=a&course=b` arrives as an array — the first value wins. */
export function firstCourseParam(value?: string | string[]): string | undefined {
  const first = Array.isArray(value) ? value[0] : value;
  return first?.trim() || undefined;
}

/**
 * Seeded rng (mulberry32): game screens render their round with a state-held
 * seed, so server and client render the identical shuffle and "play again"
 * just bumps the seed.
 */
export function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Fisher-Yates over a copy; `rng` is injectable so tests are deterministic. */
export function shuffle<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const result = [...items];
  for (let i = result.length - 1; i >= 1; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

// ---------- Match & Pair ----------

export const MATCH_PAIRS_PER_ROUND = 6;
export const MATCH_MIN_PAIRS = 3;

export interface MatchPair {
  front: string;
  back: string;
}

export interface MatchRound {
  pairs: MatchPair[];
  /** Shuffled column texts the player matches; each is one of the pairs'. */
  fronts: string[];
  backs: string[];
}

export function buildMatchRound(
  cards: { front: string; back: string }[],
  rng: () => number = Math.random,
): MatchRound | null {
  const seenFronts = new Set<string>();
  const seenBacks = new Set<string>();
  const pairs: MatchPair[] = [];
  for (const card of cards) {
    const front = card.front.trim();
    const back = card.back.trim();
    // A duplicated front or back would make the matching ambiguous.
    if (!front || !back || seenFronts.has(front) || seenBacks.has(back)) continue;
    seenFronts.add(front);
    seenBacks.add(back);
    pairs.push({ front, back });
    if (pairs.length >= MATCH_PAIRS_PER_ROUND) break;
  }
  if (pairs.length < MATCH_MIN_PAIRS) return null;
  return {
    pairs,
    fronts: shuffle(pairs.map((pair) => pair.front), rng),
    backs: shuffle(pairs.map((pair) => pair.back), rng),
  };
}

export function matchAccuracyPct(pairsFound: number, attempts: number): number {
  if (attempts <= 0) return 0;
  return Math.round((pairsFound / attempts) * 100);
}

// ---------- Fill the Gap ----------

export const GAP_ITEMS_PER_ROUND = 8;
export const GAP_MIN_ITEMS = 3;
/** A word must be at least this long to be worth blanking out. */
export const GAP_MIN_WORD_CHARS = 4;

export interface GapItem {
  /** The flashcard front, kept as the question context. */
  front: string;
  /** The back with its longest word replaced by "___". */
  prompt: string;
  /** The word that was blanked out. */
  answer: string;
}

/** Picks the blanked word of one back: its first longest word worth blanking. */
function pickGapWord(back: string): { words: string[]; index: number } | null {
  const words = back.split(/\s+/).filter(Boolean);
  let best = -1;
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    if (word.length < GAP_MIN_WORD_CHARS || !/\p{L}/u.test(word)) continue;
    if (best === -1 || word.length > words[best].length) best = i;
  }
  return best === -1 ? null : { words, index: best };
}

export function buildGapRound(
  cards: { front: string; back: string }[],
  rng: () => number = Math.random,
): GapItem[] | null {
  const seenFronts = new Set<string>();
  const seenPrompts = new Set<string>();
  const items: GapItem[] = [];
  for (const card of cards) {
    const front = card.front.trim();
    const back = card.back.trim();
    if (!front || !back || seenFronts.has(front)) continue;
    const picked = pickGapWord(back);
    if (!picked) continue;
    const prompt = picked.words
      .map((word, i) => (i === picked.index ? "___" : word))
      .join(" ");
    if (seenPrompts.has(prompt)) continue;
    seenFronts.add(front);
    seenPrompts.add(prompt);
    items.push({ front, prompt, answer: picked.words[picked.index] });
    if (items.length >= GAP_ITEMS_PER_ROUND) break;
  }
  if (items.length < GAP_MIN_ITEMS) return null;
  return shuffle(items, rng);
}

/** Gap answers compare case-insensitively, whitespace-collapsed, without edge punctuation. */
export function normalizeGapAnswer(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[.,!?;:]+$/g, "");
}

export function isGapCorrect(item: GapItem, input: string): boolean {
  const given = normalizeGapAnswer(input);
  return given.length > 0 && given === normalizeGapAnswer(item.answer);
}

// ---------- Quick Challenge ----------

export const QUICK_QUESTIONS_PER_ROUND = 5;
export const QUICK_MIN_QUESTIONS = 3;

/**
 * Quick Challenge pool: only option-based questions (mcq, true_false) — a
 * fill question is free text, not a quick pick. Duplicate prompts drop out,
 * the order shuffles, and the questions themselves stay untouched so the
 * quiz grader (`isAnswerCorrect`) grades them unchanged.
 */
export function buildQuickRound(
  questions: QuizQuestion[],
  rng: () => number = Math.random,
): QuizQuestion[] | null {
  const seenPrompts = new Set<string>();
  const pool: QuizQuestion[] = [];
  for (const question of questions) {
    if (question.type === "fill") continue;
    const prompt = question.prompt.trim();
    if (!prompt || seenPrompts.has(prompt)) continue;
    seenPrompts.add(prompt);
    pool.push(question);
    if (pool.length >= QUICK_QUESTIONS_PER_ROUND) break;
  }
  if (pool.length < QUICK_MIN_QUESTIONS) return null;
  return shuffle(pool, rng);
}
