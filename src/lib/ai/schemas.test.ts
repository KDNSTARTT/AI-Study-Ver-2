import { describe, expect, it } from "vitest";

import {
  analysisSchema,
  flashcardsSchema,
  lessonSchema,
  libraryReviewSchema,
  quizSchema,
} from "./schemas";

const validAnalysis = {
  summary: "Derivative rules and their applications.",
  topics: ["Power rule", "Product rule"],
  keyConcepts: ["d/dx x^n = n*x^(n-1)"],
  keywords: ["derivative", "calculus"],
  reviewQuestions: ["When does the product rule apply?"],
};

const validLesson = {
  title: "Derivative Rules",
  summary: "Covers the common differentiation rules.",
  estimatedMinutes: 25,
  sections: [
    {
      heading: "Power rule",
      paragraphs: ["The power rule states..."],
      keyPoints: ["d/dx x^n = n*x^(n-1)"],
    },
  ],
};

const validQuiz = {
  title: "Derivative rules check",
  questions: [
    {
      type: "mcq",
      prompt: "d/dx x^2 = ?",
      options: ["2x", "x", "x^2"],
      answerIndex: 0,
      explanation: "Power rule.",
      topic: "Power rule",
    },
    {
      type: "true_false",
      prompt: "The derivative of a constant is 0.",
      answer: true,
    },
    {
      type: "fill",
      prompt: "d/dx x^3 = ___",
      acceptedAnswers: ["3x^2", "3x²"],
    },
  ],
};

describe("analysisSchema", () => {
  it("accepts a complete analysis", () => {
    expect(analysisSchema.safeParse(validAnalysis).success).toBe(true);
  });

  it("rejects an empty summary", () => {
    expect(analysisSchema.safeParse({ ...validAnalysis, summary: "" }).success).toBe(false);
  });

  it("rejects non-array topics", () => {
    expect(analysisSchema.safeParse({ ...validAnalysis, topics: "calculus" }).success).toBe(false);
  });

  it("rejects missing fields", () => {
    const rest: Record<string, unknown> = { ...validAnalysis };
    delete rest.keywords;
    expect(analysisSchema.safeParse(rest).success).toBe(false);
  });
});

describe("lessonSchema", () => {
  it("accepts a complete lesson", () => {
    expect(lessonSchema.safeParse(validLesson).success).toBe(true);
  });

  it("rejects a fractional estimatedMinutes", () => {
    expect(lessonSchema.safeParse({ ...validLesson, estimatedMinutes: 12.5 }).success).toBe(false);
  });

  it("rejects an empty sections array", () => {
    expect(lessonSchema.safeParse({ ...validLesson, sections: [] }).success).toBe(false);
  });

  it("rejects a section without paragraphs", () => {
    const section = { heading: "H", paragraphs: [], keyPoints: ["k"] };
    expect(lessonSchema.safeParse({ ...validLesson, sections: [section] }).success).toBe(false);
  });
});

describe("flashcardsSchema", () => {
  it("accepts a deck of cards", () => {
    const deck = { cards: [{ front: "d/dx x^2", back: "2x", topic: "Power rule" }] };
    expect(flashcardsSchema.safeParse(deck).success).toBe(true);
  });

  it("defaults an omitted topic to an empty string", () => {
    const deck = { cards: [{ front: "f", back: "b" }] };
    const result = flashcardsSchema.safeParse(deck);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.cards[0].topic).toBe("");
  });

  it("rejects an empty deck", () => {
    expect(flashcardsSchema.safeParse({ cards: [] }).success).toBe(false);
  });

  it("rejects a card without a back", () => {
    const deck = { cards: [{ front: "f" }] };
    expect(flashcardsSchema.safeParse(deck).success).toBe(false);
  });
});

describe("quizSchema", () => {
  it("accepts a quiz with all three question types", () => {
    expect(quizSchema.safeParse(validQuiz).success).toBe(true);
  });

  it("rejects an mcq answerIndex outside the options range", () => {
    const bad = {
      ...validQuiz,
      questions: [{ ...validQuiz.questions[0], answerIndex: 5 }],
    };
    expect(quizSchema.safeParse(bad).success).toBe(false);
  });

  it("rejects an mcq with fewer than two options", () => {
    const bad = {
      ...validQuiz,
      questions: [{ ...validQuiz.questions[0], options: ["only one"] }],
    };
    expect(quizSchema.safeParse(bad).success).toBe(false);
  });

  it("rejects an unknown question type", () => {
    const bad = {
      ...validQuiz,
      questions: [{ ...validQuiz.questions[0], type: "essay" }],
    };
    expect(quizSchema.safeParse(bad).success).toBe(false);
  });

  it("rejects a fill question with no accepted answers", () => {
    const bad = {
      ...validQuiz,
      questions: [{ ...validQuiz.questions[2], acceptedAnswers: [] }],
    };
    expect(quizSchema.safeParse(bad).success).toBe(false);
  });

  it("defaults omitted explanation and topic to empty strings", () => {
    const minimal = {
      title: "T",
      questions: [{ type: "true_false", prompt: "2 + 2 = 4", answer: true }],
    };
    const result = quizSchema.safeParse(minimal);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.questions[0].explanation).toBe("");
      expect(result.data.questions[0].topic).toBe("");
    }
  });

  it("strips extra keys the model adds", () => {
    const extra = {
      ...validQuiz,
      questions: [{ ...validQuiz.questions[0], confidence: 0.9 }],
    };
    const result = quizSchema.safeParse(extra);
    expect(result.success).toBe(true);
    if (result.success) {
      expect("confidence" in result.data.questions[0]).toBe(false);
    }
  });
});

describe("size caps (audit F3)", () => {
  it("rejects an oversized analysis summary", () => {
    const result = analysisSchema.safeParse({
      ...validAnalysis,
      summary: "x".repeat(8_001),
    });
    expect(result.success).toBe(false);
  });

  it("accepts an analysis summary at the cap", () => {
    const result = analysisSchema.safeParse({
      ...validAnalysis,
      summary: "x".repeat(8_000),
    });
    expect(result.success).toBe(true);
  });

  it("rejects an oversized flashcard deck", () => {
    const result = flashcardsSchema.safeParse({
      cards: Array.from({ length: 41 }, (_, i) => ({ front: `f${i}`, back: "b" })),
    });
    expect(result.success).toBe(false);
  });

  it("rejects an oversized quiz", () => {
    const result = quizSchema.safeParse({
      ...validQuiz,
      questions: Array.from({ length: 21 }, () => ({ ...validQuiz.questions[0] })),
    });
    expect(result.success).toBe(false);
  });

  it("rejects oversized lesson sections", () => {
    const result = lessonSchema.safeParse({
      ...validLesson,
      sections: [
        { heading: "h", paragraphs: Array.from({ length: 21 }, () => "p"), keyPoints: ["k"] },
      ],
    });
    expect(result.success).toBe(false);
  });
});

describe("libraryReviewSchema (phase 9c upload review)", () => {
  const acceptReply = {
    verdict: "accept",
    reason: "Tài liệu là bài giảng Chuỗi số đầy đủ, nội dung rõ ràng.",
    suggestedTitle: "Giải tích 2: Chuỗi số và hội tụ",
    suggestedSubject: "Giải tích",
  };

  it("parses an accept verdict with all four keys", () => {
    expect(libraryReviewSchema.safeParse(acceptReply).success).toBe(true);
  });

  it("parses a reject verdict the same way", () => {
    const result = libraryReviewSchema.safeParse({
      ...acceptReply,
      verdict: "reject",
      reason: "Văn bản chỉ chứa quảng cáo, không có nội dung học tập.",
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.verdict).toBe("reject");
  });

  it("refuses an unknown verdict and missing keys", () => {
    expect(
      libraryReviewSchema.safeParse({ ...acceptReply, verdict: "maybe" }).success,
    ).toBe(false);
    const incomplete: Record<string, unknown> = { ...acceptReply };
    delete incomplete["suggestedSubject"];
    expect(libraryReviewSchema.safeParse(incomplete).success).toBe(false);
  });
});
