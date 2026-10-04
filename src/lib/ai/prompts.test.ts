import { describe, expect, it } from "vitest";

import { buildAnalysisMessages, buildFlashcardsMessages, buildLessonMessages, buildQuizMessages, prepareAnalysisInput } from "./prompts";

describe("prepareAnalysisInput", () => {
  it("trims surrounding whitespace", () => {
    expect(prepareAnalysisInput("  hello  \n")).toBe("hello");
  });

  it("passes text at or under the 24k budget through unchanged", () => {
    const text = "a".repeat(24_000);
    expect(prepareAnalysisInput(text)).toBe(text);
  });

  it("samples text over the budget across the document (head + middle + tail)", () => {
    const text = Array.from({ length: 30_000 }, (_, i) => String.fromCharCode(97 + (i % 26))).join("");
    const sampled = prepareAnalysisInput(text);
    expect(sampled.startsWith(text.slice(0, 12_000))).toBe(true);
    expect(sampled.endsWith(text.slice(-6_000))).toBe(true);
    expect(sampled.split("\n\n[…]\n\n").length).toBe(3);
  });
});

describe("buildAnalysisMessages", () => {
  it("system prompt fixes the JSON shape and the language rule", () => {
    const { system } = buildAnalysisMessages("Nội dung tài liệu.");
    expect(system).toContain("JSON");
    expect(system).toContain("summary");
    expect(system).toContain("topics");
    expect(system).toContain("keyConcepts");
    expect(system).toContain("keywords");
    expect(system).toContain("reviewQuestions");
    expect(system).toMatch(/same language/i);
    expect(system).toMatch(/partial excerpt/i);
  });

  it("user message carries the material text under a short label", () => {
    const { user } = buildAnalysisMessages("Nội dung tài liệu.");
    expect(user.startsWith("Material text:")).toBe(true);
    expect(user).toContain("Nội dung tài liệu.");
  });
});

describe("buildLessonMessages", () => {
  const analysis = {
    summary: "Chuỗi số hội tụ và tiêu chuẩn so sánh.",
    topics: ["Chuỗi số"],
    keyConcepts: ["Tiêu chuẩn so sánh"],
    keywords: ["chuỗi"],
    reviewQuestions: ["Khi nào chuỗi hội tụ?"],
  };

  it("system prompt fixes the lesson JSON shape and the language rule", () => {
    const { system } = buildLessonMessages(analysis);
    expect(system).toContain("title");
    expect(system).toContain("estimatedMinutes");
    expect(system).toContain("sections");
    expect(system).toContain("keyPoints");
    expect(system).toMatch(/same language/i);
    expect(system).toMatch(/analysis/i);
  });

  it("user message carries the analysis content as JSON", () => {
    const { user } = buildLessonMessages(analysis);
    expect(user).toContain("Chuỗi số hội tụ và tiêu chuẩn so sánh.");
    expect(user).toContain("reviewQuestions");
  });
});

describe("buildFlashcardsMessages", () => {
  const analysis = {
    summary: "Chuỗi số hội tụ.",
    topics: ["Chuỗi số"],
    keyConcepts: ["Tiêu chuẩn so sánh"],
    keywords: ["chuỗi"],
    reviewQuestions: ["Khi nào hội tụ?"],
  };
  const outline = {
    title: "Chuỗi số",
    summary: "Bài học về chuỗi số.",
    sections: [{ heading: "Khái niệm", keyPoints: ["Hội tụ", "Phân kỳ"] }],
  };

  it("system prompt fixes the cards JSON shape, the 12-20 range and the language rule", () => {
    const { system } = buildFlashcardsMessages(analysis, outline);
    expect(system).toContain("cards");
    expect(system).toContain("12-20");
    expect(system).toContain("front");
    expect(system).toContain("back");
    expect(system).toContain("topic");
    expect(system).toMatch(/same language/i);
  });

  it("user message carries the analysis and the lesson outline as JSON", () => {
    const { user } = buildFlashcardsMessages(analysis, outline);
    expect(user).toContain("Chuỗi số hội tụ.");
    expect(user).toContain("Khái niệm");
    expect(user).toContain("Phân kỳ");
  });

  it("topic scope (gap generation) constrains the deck and pins the card topic", () => {
    const { system } = buildFlashcardsMessages(analysis, outline, { topic: "Chuỗi số dương" });
    expect(system).toContain('single weak topic "Chuỗi số dương"');
    expect(system).toContain('"topic" exactly to "Chuỗi số dương"');
    expect(system).toContain("8-12 cards");
  });

  it("without a topic the flashcards prompt stays lesson-wide", () => {
    const { system } = buildFlashcardsMessages(analysis, outline);
    expect(system).not.toContain("single weak topic");
    expect(system).toContain("12-20");
  });
});

describe("buildQuizMessages", () => {
  const analysis = {
    summary: "Chuỗi số hội tụ.",
    topics: ["Chuỗi số"],
    keyConcepts: ["Tiêu chuẩn so sánh"],
    keywords: ["chuỗi"],
    reviewQuestions: ["Khi nào hội tụ?"],
  };
  const outline = {
    title: "Chuỗi số",
    summary: "Bài học về chuỗi số.",
    sections: [{ heading: "Khái niệm", keyPoints: ["Hội tụ"] }],
  };

  it("system prompt fixes the quiz JSON shape, the 6-8 range and the language rule", () => {
    const { system } = buildQuizMessages(analysis, outline);
    expect(system).toContain("6-8");
    expect(system).toContain("mcq");
    expect(system).toContain("true_false");
    expect(system).toContain("fill");
    expect(system).toContain("answerIndex");
    expect(system).toContain("acceptedAnswers");
    expect(system).toMatch(/same language/i);
  });

  it("user message carries the analysis and the lesson outline as JSON", () => {
    const { user } = buildQuizMessages(analysis, outline);
    expect(user).toContain("Chuỗi số hội tụ.");
    expect(user).toContain("Khái niệm");
  });

  it("topic scope (gap generation) constrains the questions and pins the question topic", () => {
    const { system } = buildQuizMessages(analysis, outline, { topic: "Chuỗi số dương" });
    expect(system).toContain('single weak topic "Chuỗi số dương"');
    expect(system).toContain("4-6 questions");
  });
});
