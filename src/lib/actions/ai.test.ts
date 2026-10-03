import { beforeEach, describe, expect, it, vi } from "vitest";

import { analyzeMaterialAction, generateFlashcardsAction, generateLessonAction } from "./ai";

const { chatJSON, getMaterialAnalysisInput, updateMaterialStatus, upsertAnalysis, getMaterialAnalyses, getLessonForMaterial, createLesson, updateLesson, getLesson, getLessonFlashcards, deleteAiFlashcardsByLesson, createFlashcards } = vi.hoisted(() => ({
  chatJSON: vi.fn(),
  getMaterialAnalysisInput: vi.fn(),
  updateMaterialStatus: vi.fn(),
  upsertAnalysis: vi.fn(),
  getMaterialAnalyses: vi.fn(),
  getLessonForMaterial: vi.fn(),
  createLesson: vi.fn(),
  updateLesson: vi.fn(),
  getLesson: vi.fn(),
  getLessonFlashcards: vi.fn(),
  deleteAiFlashcardsByLesson: vi.fn(),
  createFlashcards: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/lib/data-provider", () => ({
  getDataProvider: () => ({
    getMaterialAnalysisInput,
    updateMaterialStatus,
    upsertAnalysis,
    getMaterialAnalyses,
    getLessonForMaterial,
    createLesson,
    updateLesson,
    getLesson,
    getLessonFlashcards,
    deleteAiFlashcardsByLesson,
    createFlashcards,
  }),
}));

vi.mock("@/lib/supabase/config", () => ({ isSupabaseConfigured: () => true }));

// prompts.ts (unmocked) imports sampleText from the real chat module, so keep
// the actual exports and override only chatJSON.
vi.mock("@/lib/ai/chat", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai/chat")>()),
  chatJSON,
}));

const INPUT = { courseId: "c1", name: "Tai lieu", rawText: "Noi dung tai lieu" };

describe("analyzeMaterialAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getMaterialAnalysisInput.mockResolvedValue(INPUT);
    updateMaterialStatus.mockResolvedValue(undefined);
    upsertAnalysis.mockResolvedValue(undefined);
  });

  it("records the error status and returns aiFailed when the AI call fails", async () => {
    chatJSON.mockRejectedValue(new Error("AI provider returned 500: boom"));

    const result = await analyzeMaterialAction("m1");

    expect(result).toEqual({ ok: false, error: "aiFailed" });
    expect(updateMaterialStatus).toHaveBeenNthCalledWith(1, "m1", "processing");
    expect(updateMaterialStatus).toHaveBeenNthCalledWith(2, "m1", "error", "AI provider returned 500: boom");
  });

  it("does not crash and logs when the error-status write itself fails", async () => {
    chatJSON.mockRejectedValue(new Error("AI provider returned 500: boom"));
    // the second call (status "error") is the one that fails
    updateMaterialStatus.mockImplementation((_id: string, status: string) =>
      status === "error" ? Promise.reject(new Error("RLS write failed")) : Promise.resolve(),
    );
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const result = await analyzeMaterialAction("m1");

    expect(result).toEqual({ ok: false, error: "aiFailed" });
    expect(logged).toHaveBeenCalledTimes(1);
    expect(String(logged.mock.calls[0][0])).toContain("analyzeMaterialAction");
    logged.mockRestore();
  });

  it("returns noText without touching statuses when the material has no raw text", async () => {
    getMaterialAnalysisInput.mockResolvedValue({ ...INPUT, rawText: "   " });

    const result = await analyzeMaterialAction("m1");

    expect(result).toEqual({ ok: false, error: "noText" });
    expect(updateMaterialStatus).not.toHaveBeenCalled();
    expect(chatJSON).not.toHaveBeenCalled();
  });
});

const ANALYSIS_ROW = {
  id: "ma1",
  materialId: "m1",
  summary: "Chuỗi số hội tụ.",
  topics: ["Chuỗi số"],
  keyConcepts: ["Tiêu chuẩn so sánh"],
  keywords: ["chuỗi"],
  reviewQuestions: ["Khi nào hội tụ?"],
  generatedAt: "2025-01-02T00:00:00.000Z",
};

const LESSON_RESULT = {
  title: "Chuỗi số",
  summary: "Bài học về chuỗi số.",
  estimatedMinutes: 30,
  sections: [{ heading: "Khái niệm", paragraphs: ["Định nghĩa chuỗi."], keyPoints: ["Hội tụ"] }],
};

const existingLesson = (source: string) => ({
  id: "lesson-1",
  courseId: "c1",
  materialId: "m1",
  title: "Cũ",
  summary: "Cũ",
  estimatedMinutes: 15,
  sections: [{ heading: "H", paragraphs: ["P"], keyPoints: ["K"] }],
  flashcardCount: 0,
  source,
  createdAt: "2025-01-02T00:00:00.000Z",
});

describe("generateLessonAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getMaterialAnalysisInput.mockResolvedValue(INPUT);
    getMaterialAnalyses.mockResolvedValue([ANALYSIS_ROW]);
    getLessonForMaterial.mockResolvedValue(null);
    createLesson.mockResolvedValue({ id: "lesson-9" });
    updateLesson.mockResolvedValue(undefined);
  });

  it("creates a lesson from the analysis via the gateway", async () => {
    chatJSON.mockResolvedValue(LESSON_RESULT);

    const result = await generateLessonAction("m1");

    expect(result).toEqual({ ok: true, lessonId: "lesson-9" });
    expect(chatJSON).toHaveBeenCalledTimes(1);
    expect(createLesson).toHaveBeenCalledWith("m1", LESSON_RESULT);
    expect(updateLesson).not.toHaveBeenCalled();
  });

  it("regenerates an unedited lesson in place with source ai", async () => {
    chatJSON.mockResolvedValue(LESSON_RESULT);
    getLessonForMaterial.mockResolvedValue(existingLesson("ai"));

    const result = await generateLessonAction("m1");

    expect(result).toEqual({ ok: true, lessonId: "lesson-1" });
    expect(updateLesson).toHaveBeenCalledWith("lesson-1", LESSON_RESULT, "ai");
    expect(createLesson).not.toHaveBeenCalled();
  });

  it("regenerates an edited lesson only with the explicit overwrite flag", async () => {
    chatJSON.mockResolvedValue(LESSON_RESULT);
    getLessonForMaterial.mockResolvedValue(existingLesson("ai_edited"));

    const refused = await generateLessonAction("m1");
    expect(refused).toEqual({ ok: false, error: "needsOverwriteConfirm" });
    expect(chatJSON).not.toHaveBeenCalled();

    const allowed = await generateLessonAction("m1", { overwriteEdited: true });
    expect(allowed).toEqual({ ok: true, lessonId: "lesson-1" });
    expect(updateLesson).toHaveBeenCalledWith("lesson-1", LESSON_RESULT, "ai");
  });

  it("refuses to generate when the material has no analysis yet", async () => {
    getMaterialAnalyses.mockResolvedValue([]);

    const result = await generateLessonAction("m1");

    expect(result).toEqual({ ok: false, error: "noAnalysis" });
    expect(chatJSON).not.toHaveBeenCalled();
  });

  it("returns aiFailed and keeps the old lesson when the AI call fails", async () => {
    chatJSON.mockRejectedValue(new Error("AI provider returned 500: boom"));
    getLessonForMaterial.mockResolvedValue(existingLesson("ai"));

    const result = await generateLessonAction("m1");

    expect(result).toEqual({ ok: false, error: "aiFailed" });
    expect(updateLesson).not.toHaveBeenCalled();
    expect(createLesson).not.toHaveBeenCalled();
  });
});

const CARDS_RESULT = {
  cards: [
    { front: "Chuỗi hình học hội tụ khi nào?", back: "Khi |q| < 1.", topic: "Chuỗi hình học" },
    { front: "Tiêu chuẩn so sánh?", back: "So với chuỗi p.", topic: "" },
  ],
};

const lessonWithCourse = (overrides: Record<string, unknown> = {}) => ({
  id: "lesson-1",
  courseId: "c1",
  materialId: "m1",
  title: "Chuỗi số",
  summary: "Tóm tắt",
  estimatedMinutes: 25,
  sections: [{ heading: "Khái niệm", paragraphs: ["P"], keyPoints: ["K"] }],
  flashcardCount: 0,
  source: "ai",
  createdAt: "2025-01-02T00:00:00.000Z",
  ...overrides,
});

describe("generateFlashcardsAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getLesson.mockResolvedValue(lessonWithCourse());
    getMaterialAnalyses.mockResolvedValue([ANALYSIS_ROW]);
    getLessonFlashcards.mockResolvedValue([]);
    deleteAiFlashcardsByLesson.mockResolvedValue(undefined);
    createFlashcards.mockResolvedValue(undefined);
  });

  it("generates a deck from the analysis and bulk-inserts it", async () => {
    chatJSON.mockResolvedValue(CARDS_RESULT);

    const result = await generateFlashcardsAction("lesson-1");

    expect(result).toEqual({ ok: true });
    expect(chatJSON).toHaveBeenCalledTimes(1);
    expect(createFlashcards).toHaveBeenCalledWith("lesson-1", CARDS_RESULT.cards);
    expect(deleteAiFlashcardsByLesson).not.toHaveBeenCalled();
  });

  it("regenerating deletes only the unedited ai cards first, then inserts", async () => {
    chatJSON.mockResolvedValue(CARDS_RESULT);
    getLessonFlashcards.mockResolvedValue([
      { id: "f1", source: "ai" },
      { id: "f2", source: "manual" },
    ]);

    const result = await generateFlashcardsAction("lesson-1");

    expect(result).toEqual({ ok: true });
    expect(deleteAiFlashcardsByLesson).toHaveBeenCalledWith("lesson-1");
    expect(createFlashcards).toHaveBeenCalledWith("lesson-1", CARDS_RESULT.cards);
  });

  it("keeps the old deck untouched when the AI call fails", async () => {
    chatJSON.mockRejectedValue(new Error("AI provider returned 500: boom"));

    const result = await generateFlashcardsAction("lesson-1");

    expect(result).toEqual({ ok: false, error: "aiFailed" });
    expect(deleteAiFlashcardsByLesson).not.toHaveBeenCalled();
    expect(createFlashcards).not.toHaveBeenCalled();
  });

  it("refuses to generate when the material has no analysis", async () => {
    getMaterialAnalyses.mockResolvedValue([]);

    const result = await generateFlashcardsAction("lesson-1");

    expect(result).toEqual({ ok: false, error: "noAnalysis" });
    expect(chatJSON).not.toHaveBeenCalled();
  });

  it("returns unknown when the lesson does not exist", async () => {
    getLesson.mockRejectedValue(new Error("Lesson not found: nope"));

    const result = await generateFlashcardsAction("nope");

    expect(result).toEqual({ ok: false, error: "unknown" });
  });
});
