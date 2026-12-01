import { describe, expect, it } from "vitest";

import { isAnswerCorrect, quizProgressPct } from "./quiz";
import type { QuizQuestion } from "./types";

const mcq: QuizQuestion = {
  id: "q1",
  type: "mcq",
  prompt: "d/dx x^2 = ?",
  explanation: "Power rule.",
  topic: "Power rule",
  options: ["2x", "x", "x^2"],
  answerIndex: 0,
};

const trueFalse: QuizQuestion = {
  id: "q2",
  type: "true_false",
  prompt: "The derivative of a constant is 0.",
  explanation: "Constant rule.",
  topic: "Basics",
  answer: true,
};

const fill: QuizQuestion = {
  id: "q3",
  type: "fill",
  prompt: "d/dx x^3 = ___",
  explanation: "Power rule.",
  topic: "Power rule",
  acceptedAnswers: ["3x^2", "3x²"],
};

describe("isAnswerCorrect", () => {
  it("scores mcq by option index", () => {
    expect(isAnswerCorrect(mcq, "0")).toBe(true);
    expect(isAnswerCorrect(mcq, "1")).toBe(false);
  });

  it("scores true_false by boolean string", () => {
    expect(isAnswerCorrect(trueFalse, "true")).toBe(true);
    expect(isAnswerCorrect(trueFalse, "false")).toBe(false);
  });

  it("scores fill with normalization (case, spaces, comma/dot)", () => {
    expect(isAnswerCorrect(fill, "3X^2")).toBe(true);
    expect(isAnswerCorrect(fill, "  3x²  ")).toBe(true);
    expect(isAnswerCorrect(fill, "2x^3")).toBe(false);
  });

  it("scores equivalent Unicode forms while preserving Vietnamese diacritics", () => {
    const nfc = "công bội";
    const nfd = nfc.normalize("NFD");
    expect(isAnswerCorrect({ ...fill, acceptedAnswers: [nfc] }, nfd)).toBe(true);
    expect(isAnswerCorrect({ ...fill, acceptedAnswers: [nfd] }, nfc)).toBe(true);
    expect(isAnswerCorrect({ ...fill, acceptedAnswers: [nfd] }, "cong boi")).toBe(false);
  });

  it("scores null and empty answers as incorrect", () => {
    expect(isAnswerCorrect(mcq, null)).toBe(false);
    expect(isAnswerCorrect(fill, "   ")).toBe(false);
  });
});

describe("quizProgressPct", () => {
  it("counts the question in progress, not the completed ones", () => {
    // 1 of 8 must already show movement; the old (index / total) formula showed 0%.
    expect(quizProgressPct(0, 8)).toBe(13);
  });

  it("reaches 100 on the last question", () => {
    expect(quizProgressPct(7, 8)).toBe(100);
    expect(quizProgressPct(0, 1)).toBe(100);
  });

  it("increases monotonically across the run", () => {
    const run = Array.from({ length: 8 }, (_, i) => quizProgressPct(i, 8));
    expect(run).toEqual([...run].sort((a, b) => a - b));
    expect(new Set(run).size).toBe(8);
  });

  it("guards an empty quiz and an out-of-range index", () => {
    expect(quizProgressPct(0, 0)).toBe(0);
    expect(quizProgressPct(9, 8)).toBe(100);
    expect(quizProgressPct(-1, 8)).toBe(13);
  });
});
