import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  generateCardsFromGapAction,
  generateQuizFromGapAction,
  setGapStatusAction,
} from "./gaps";

const {
  setGapStatus,
  getGap,
  getMaterials,
  getMaterialAnalyses,
  getLessonForMaterial,
  getLessonFlashcards,
  getQuizForLesson,
  createFlashcards,
  createQuiz,
  chatJSON,
  isSupabaseConfigured,
} = vi.hoisted(() => ({
  setGapStatus: vi.fn(),
  getGap: vi.fn(),
  getMaterials: vi.fn(),
  getMaterialAnalyses: vi.fn(),
  getLessonForMaterial: vi.fn(),
  getLessonFlashcards: vi.fn(),
  getQuizForLesson: vi.fn(),
  createFlashcards: vi.fn(),
  createQuiz: vi.fn(),
  chatJSON: vi.fn(),
  isSupabaseConfigured: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/lib/data-provider", () => ({
  getDataProvider: () => ({
    setGapStatus,
    getGap,
    getMaterials,
    getMaterialAnalyses,
    getLessonForMaterial,
    getLessonFlashcards,
    getQuizForLesson,
    createFlashcards,
    createQuiz,
  }),
}));

vi.mock("@/lib/ai/chat", () => ({ chatJSON }));
vi.mock("@/lib/supabase/config", () => ({ isSupabaseConfigured }));

const GAP = {
  id: "gap-1",
  courseId: "c1",
  topic: "Chuỗi số dương: các tiêu chuẩn",
  accuracyPct: 42,
  severity: "high",
  status: "open",
  lastSeenAt: "2026-10-01T09:00:00.000Z",
};

const MATERIAL = { id: "m1", courseId: "c1", status: "analyzed" };

const ANALYSIS = {
  id: "ma-1",
  materialId: "m1",
  summary: "Chuỗi số dương và các tiêu chuẩn.",
  topics: ["Chuỗi số dương"],
  keyConcepts: ["Tiêu chuẩn so sánh"],
  keywords: [],
  reviewQuestions: [],
  generatedAt: "2026-10-01T09:00:00.000Z",
};

const LESSON = {
  id: "l1",
  courseId: "c1",
  materialId: "m1",
  title: "Chuỗi số",
  summary: "Bài học chuỗi số.",
  sections: [{ heading: "Khái niệm", paragraphs: ["..."], keyPoints: ["Hội tụ"] }],
  flashcardCount: 0,
};

describe("setGapStatusAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setGapStatus.mockResolvedValue(undefined);
  });

  it("forwards the gap id and status to the provider", async () => {
    const result = await setGapStatusAction("gap-1", "mastered");

    expect(result).toEqual({ ok: true });
    expect(setGapStatus).toHaveBeenCalledWith("gap-1", "mastered");
  });

  it("rejects an unknown status without writing", async () => {
    const result = await setGapStatusAction("gap-1", "closed");

    expect(result).toEqual({ ok: false });
    expect(setGapStatus).not.toHaveBeenCalled();
  });

  it("rejects a blank gap id without writing", async () => {
    const result = await setGapStatusAction("  ", "mastered");

    expect(result).toEqual({ ok: false });
    expect(setGapStatus).not.toHaveBeenCalled();
  });
});

describe("generateCardsFromGapAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getGap.mockResolvedValue(GAP);
    getMaterials.mockResolvedValue([MATERIAL]);
    getMaterialAnalyses.mockResolvedValue([ANALYSIS]);
    getLessonForMaterial.mockResolvedValue(LESSON);
    getLessonFlashcards.mockResolvedValue([]);
    createFlashcards.mockResolvedValue(undefined);
    chatJSON.mockResolvedValue({ cards: [{ front: "F?", back: "B.", topic: "khác" }] });
    isSupabaseConfigured.mockReturnValue(true);
  });

  it("generates topic-scoped cards into the matched lesson deck", async () => {
    const result = await generateCardsFromGapAction("gap-1");

    expect(result).toEqual({ ok: true, count: 1 });
    expect(chatJSON).toHaveBeenCalledTimes(1);
    expect(createFlashcards).toHaveBeenCalledWith("l1", [
      { front: "F?", back: "B.", topic: "Chuỗi số dương: các tiêu chuẩn" },
    ]);
  });

  it("never calls the AI when no analyzed material matches the topic", async () => {
    getMaterialAnalyses.mockResolvedValue([
      { ...ANALYSIS, topics: ["Đạo hàm"], keyConcepts: [] },
    ]);

    const result = await generateCardsFromGapAction("gap-1");

    expect(result).toEqual({ ok: false, error: "noSource" });
    expect(chatJSON).not.toHaveBeenCalled();
    expect(createFlashcards).not.toHaveBeenCalled();
  });

  it("reports noSource when the matched material has no lesson yet", async () => {
    getLessonForMaterial.mockResolvedValue(null);

    const result = await generateCardsFromGapAction("gap-1");

    expect(result).toEqual({ ok: false, error: "noSource" });
    expect(chatJSON).not.toHaveBeenCalled();
  });

  it("returns unknown for a missing gap", async () => {
    getGap.mockResolvedValue(null);

    expect(await generateCardsFromGapAction("gap-1")).toEqual({ ok: false, error: "unknown" });
  });

  it("distinguishes a failed provider read from a missing source", async () => {
    getMaterials.mockRejectedValue(new Error("db hiccup"));

    const result = await generateCardsFromGapAction("gap-1");

    expect(result).toEqual({ ok: false, error: "unknown" });
    expect(chatJSON).not.toHaveBeenCalled();
    expect(createFlashcards).not.toHaveBeenCalled();
  });

  it("refuses a topic that already has cards in the matched deck", async () => {
    getLessonFlashcards.mockResolvedValue([
      { id: "f1", topic: "chuỗi số dương: các tiêu chuẩn" },
    ]);

    const result = await generateCardsFromGapAction("gap-1");

    expect(result).toEqual({ ok: false, error: "cardsExist" });
    expect(chatJSON).not.toHaveBeenCalled();
    expect(createFlashcards).not.toHaveBeenCalled();
  });

  it("maps an AI failure to aiFailed", async () => {
    chatJSON.mockRejectedValue(new Error("boom"));

    const result = await generateCardsFromGapAction("gap-1");

    expect(result).toEqual({ ok: false, error: "aiFailed" });
    expect(createFlashcards).not.toHaveBeenCalled();
  });

  it("uses canned content in mock mode, still pinned to the gap topic", async () => {
    isSupabaseConfigured.mockReturnValue(false);

    const result = await generateCardsFromGapAction("gap-1");

    expect(result?.ok).toBe(true);
    expect(chatJSON).not.toHaveBeenCalled();
    const [lessonId, cards] = createFlashcards.mock.calls[0];
    expect(lessonId).toBe("l1");
    expect(cards.every((card: { topic: string }) => card.topic === GAP.topic)).toBe(true);
  });
});

describe("generateQuizFromGapAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getGap.mockResolvedValue(GAP);
    getMaterials.mockResolvedValue([MATERIAL]);
    getMaterialAnalyses.mockResolvedValue([ANALYSIS]);
    getLessonForMaterial.mockResolvedValue(LESSON);
    getQuizForLesson.mockResolvedValue(null);
    createQuiz.mockResolvedValue({ id: "quiz-9" });
    chatJSON.mockResolvedValue({
      title: "Kiểm tra chủ đề",
      questions: [{ type: "mcq", prompt: "P?", options: ["a", "b"], answerIndex: 0, explanation: "e", topic: "khác" }],
    });
    isSupabaseConfigured.mockReturnValue(true);
  });

  it("creates a topic-scoped quiz for the matched lesson", async () => {
    const result = await generateQuizFromGapAction("gap-1");

    expect(result).toEqual({ ok: true, quizId: "quiz-9" });
    expect(createQuiz).toHaveBeenCalledWith("l1", {
      title: "Kiểm tra chủ đề",
      questions: [
        { type: "mcq", prompt: "P?", options: ["a", "b"], answerIndex: 0, explanation: "e", topic: "Chuỗi số dương: các tiêu chuẩn" },
      ],
    });
  });

  it("refuses when the matched lesson already has a quiz, without calling the AI", async () => {
    getQuizForLesson.mockResolvedValue({ id: "quiz-1" });

    const result = await generateQuizFromGapAction("gap-1");

    expect(result).toEqual({ ok: false, error: "quizExists" });
    expect(chatJSON).not.toHaveBeenCalled();
    expect(createQuiz).not.toHaveBeenCalled();
  });
});
