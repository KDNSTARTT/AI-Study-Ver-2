import { describe, expect, it } from "vitest";

import type { QuizQuestion } from "./types";
import {
  buildGapRound,
  buildMatchRound,
  buildQuickRound,
  isGapCorrect,
  matchAccuracyPct,
  normalizeGapAnswer,
  shuffle,
} from "./minigames";

/** Deterministic rng: cycles through 0.9, 0.5, 0.1, 0.7, … (never 0 or 1). */
function stubRng(values: number[]): () => number {
  let index = 0;
  return () => values[index++ % values.length];
}

const card = (front: string, back: string) => ({ front, back });

describe("shuffle", () => {
  it("returns a permutation of the same items", () => {
    const items = ["a", "b", "c", "d", "e"];
    const shuffled = shuffle(items, stubRng([0.9, 0.5, 0.1, 0.7]));
    expect([...shuffled].sort()).toEqual([...items].sort());
    expect(shuffled).not.toBe(items);
  });

  it("is deterministic for a fixed rng", () => {
    const items = ["a", "b", "c", "d", "e"];
    expect(shuffle(items, stubRng([0.9, 0.5, 0.1, 0.7]))).toEqual(
      shuffle(items, stubRng([0.9, 0.5, 0.1, 0.7])),
    );
  });

  it("handles an empty list and a single item", () => {
    expect(shuffle([], stubRng([0.5]))).toEqual([]);
    expect(shuffle(["only"], stubRng([0.5]))).toEqual(["only"]);
  });
});

describe("buildMatchRound", () => {
  const deck = [
    card("Định nghĩa giới hạn?", "Giá trị dần tới L"),
    card("Định nghĩa đạo hàm?", "Giới hạn của tỉ số hiệu"),
    card("Chuỗi hội tụ khi nào?", "Dãy tổng riêng có giới hạn"),
    card("Bán kính hội tụ?", "|x| < R"),
    card("Tiêu chuẩn so sánh?", "So với chuỗi p"),
    card("Chuỗi hình học?", "|q| < 1"),
  ];

  it("builds six shuffled pairs with unique fronts and backs", () => {
    const round = buildMatchRound(deck, stubRng([0.9, 0.5, 0.1, 0.7]));
    expect(round).not.toBeNull();
    expect(round!.pairs).toHaveLength(6);
    const fronts = round!.fronts;
    const backs = round!.backs;
    expect(new Set(fronts).size).toBe(6);
    expect(new Set(backs).size).toBe(6);
    // Both columns are permutations of the same pair texts.
    expect([...fronts].sort()).toEqual(deck.map((c) => c.front).sort());
    expect([...backs].sort()).toEqual(deck.map((c) => c.back).sort());
  });

  it("dedupes duplicate fronts and duplicate backs (first wins)", () => {
    const dupDeck = [
      card("Câu hỏi A", "Đáp án A"),
      card("Câu hỏi A", "Đáp án A khác"),
      card("Câu hỏi B", "Đáp án B"),
      card("Câu hỏi C", "Đáp án B"),
      card("Câu hỏi D", "Đáp án D"),
    ];
    const round = buildMatchRound(dupDeck, stubRng([0.5]));
    expect(round!.pairs).toHaveLength(3);
    expect(round!.pairs.map((p) => p.front).sort()).toEqual(["Câu hỏi A", "Câu hỏi B", "Câu hỏi D"]);
    expect(round!.pairs.every((p) => p.back !== "Đáp án B khác")).toBe(true);
  });

  it("returns null when fewer than three usable pairs exist", () => {
    expect(buildMatchRound([], stubRng([0.5]))).toBeNull();
    expect(buildMatchRound([card("A?", "A"), card("B?", "B")], stubRng([0.5]))).toBeNull();
    // Three raw cards but only two usable after dedupe.
    expect(
      buildMatchRound([card("A?", "A"), card("A?", "x"), card("B?", "B")], stubRng([0.5])),
    ).toBeNull();
  });

  it("caps the round at six pairs from a large deck", () => {
    const big = Array.from({ length: 20 }, (_, i) => card(`Hỏi ${i}`, `Đáp ${i}`));
    const round = buildMatchRound(big, stubRng([0.5]));
    expect(round!.pairs).toHaveLength(6);
  });
});

describe("matchAccuracyPct", () => {
  it("scores found pairs over attempts", () => {
    expect(matchAccuracyPct(6, 8)).toBe(75);
    expect(matchAccuracyPct(3, 3)).toBe(100);
  });

  it("reads zero with no attempts", () => {
    expect(matchAccuracyPct(0, 0)).toBe(0);
  });
});

describe("buildGapRound", () => {
  const deck = [
    card("Giới hạn là gì?", "The value the function approaches"),
    card("Đạo hàm là gì?", "The limit of the difference quotient"),
    card("Chuỗi là gì?", "A sum of infinitely many terms"),
    card("Tích phân là gì?", "The area under the curve"),
  ];

  it("blanks the longest word of the back and keeps the front as context", () => {
    const round = buildGapRound(deck, stubRng([0.5]));
    expect(round).not.toBeNull();
    const first = round![0];
    expect(first.answer).toBe("approaches");
    expect(first.prompt).toContain("___");
    expect(first.prompt).not.toContain("approaches");
    expect(round).toHaveLength(4);
  });

  it("skips cards whose back has no blankable word", () => {
    const short = [
      card("A?", "OK!"),
      card("B?", "Yes, the limit exists for all x in the domain"),
      card("C?", "No."),
      card("D?", "The derivative measures the rate of change"),
      card("E?", "The integral accumulates the area over the interval"),
    ];
    const round = buildGapRound(short, stubRng([0.5]));
    expect(round).not.toBeNull();
    expect(round!.map((item) => item.front).sort()).toEqual(["B?", "D?", "E?"]);
  });

  it("dedupes duplicate fronts and returns null under three usable items", () => {
    expect(buildGapRound([], stubRng([0.5]))).toBeNull();
    const dup = [
      card("Same?", "The value approaches the limit L now"),
      card("Same?", "Another sentence with a blankable word here"),
      card("B?", "The derivative measures the rate of change"),
      card("C?", "A sequence converges when its partial sums settle"),
    ];
    const round = buildGapRound(dup, stubRng([0.5]));
    expect(round).not.toBeNull();
    expect(round).toHaveLength(3);
    expect(round!.filter((item) => item.front === "Same?")).toHaveLength(1);
  });

  it("grades answers case- and punctuation-insensitively", () => {
    const round = buildGapRound(deck, stubRng([0.5]));
    const item = round!.find((candidate) => candidate.answer === "approaches")!;
    expect(isGapCorrect(item, "  APPROACHES ")).toBe(true);
    expect(isGapCorrect(item, "approaches.")).toBe(true);
    expect(isGapCorrect(item, "converges")).toBe(false);
    expect(isGapCorrect(item, "")).toBe(false);
  });

  it("lowercases, collapses whitespace and strips trailing punctuation", () => {
    expect(normalizeGapAnswer("  Hello,   World! ")).toBe("hello, world");
  });
});

describe("buildQuickRound", () => {
  const mcq = (prompt: string, answerIndex = 0): QuizQuestion => ({
    id: prompt,
    type: "mcq",
    prompt,
    options: ["Đáp án đúng", "Đáp án sai"],
    answerIndex,
    explanation: "e",
    topic: "t",
  });
  const trueFalse = (prompt: string): QuizQuestion => ({
    id: prompt,
    type: "true_false",
    prompt,
    answer: true,
    explanation: "e",
    topic: "t",
  });
  const fill = (prompt: string): QuizQuestion => ({
    id: prompt,
    type: "fill",
    prompt,
    acceptedAnswers: ["2"],
    explanation: "e",
    topic: "t",
  });

  it("keeps only option-based questions and dedupes by prompt", () => {
    const round = buildQuickRound(
      [mcq("Q1"), fill("F1"), trueFalse("Q2"), mcq("Q1"), mcq("Q3"), trueFalse("Q4")],
      stubRng([0.5]),
    );
    expect(round).not.toBeNull();
    expect(round!.map((q) => q.prompt).sort()).toEqual(["Q1", "Q2", "Q3", "Q4"]);
    expect(round!.every((q) => q.type !== "fill")).toBe(true);
  });

  it("returns null with fewer than three option-based questions", () => {
    expect(buildQuickRound([mcq("Q1"), fill("F1")], stubRng([0.5]))).toBeNull();
  });

  it("caps the round at five questions from a large pool", () => {
    const pool = Array.from({ length: 12 }, (_, i) => mcq(`Câu ${i}`));
    const round = buildQuickRound(pool, stubRng([0.5]));
    expect(round).toHaveLength(5);
  });

  it("shuffles the question order for a fixed rng and keeps the questions intact", () => {
    const pool = [mcq("Q1"), mcq("Q2"), mcq("Q3"), mcq("Q4"), trueFalse("Q5")];
    const round = buildQuickRound(pool, stubRng([0.9, 0.5, 0.1, 0.7]));
    expect(round).not.toBeNull();
    expect([...round!].sort((a, b) => a.prompt.localeCompare(b.prompt)).map((q) => q.prompt)).toEqual([
      "Q1",
      "Q2",
      "Q3",
      "Q4",
      "Q5",
    ]);
    // The mcq answer survives the shuffle untouched.
    expect(round!.every((q) => q.type !== "mcq" || q.options[q.answerIndex] === "Đáp án đúng")).toBe(
      true,
    );
  });
});
