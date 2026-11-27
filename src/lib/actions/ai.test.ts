import { beforeEach, describe, expect, it, vi } from "vitest";

import { D1Client } from "../cloudflare/d1-client";
import { createD1DataProvider } from "../cloudflare/provider";
import { createTestDb, sqliteTransport } from "../cloudflare/sqlite-testing";
import { analyzeMaterialAction, generateFlashcardsAction, generateLessonAction, generateQuizAction } from "./ai";

const { chatJSON, getMaterialAnalysisInput, updateMaterialStatus, upsertAnalysis, getMaterialAnalyses, getLessonForMaterial, createLesson, updateLesson, getLesson, getLessonFlashcards, deleteAiFlashcardsByLesson, createFlashcards, getQuizForLesson, createQuiz, updateQuiz } = vi.hoisted(() => ({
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
  getQuizForLesson: vi.fn(),
  createQuiz: vi.fn(),
  updateQuiz: vi.fn(),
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
    getQuizForLesson,
    createQuiz,
    updateQuiz,
  }),
}));

vi.mock("@/lib/cloudflare/config", () => ({ isD1EnvPresent: () => true }));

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
    getLesson.mockResolvedValue(null);
    createLesson.mockResolvedValue({ id: "lesson-9" });
    updateLesson.mockResolvedValue(true);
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
    getLesson.mockResolvedValue(existingLesson("ai"));

    const result = await generateLessonAction("m1", { regenerateLessonId: "lesson-1" });

    expect(result).toEqual({ ok: true, lessonId: "lesson-1" });
    expect(updateLesson).toHaveBeenCalledWith("lesson-1", LESSON_RESULT, "ai", true);
    expect(createLesson).not.toHaveBeenCalled();
  });

  it("regenerates an edited lesson only with the explicit overwrite flag", async () => {
    chatJSON.mockResolvedValue(LESSON_RESULT);
    getLesson.mockResolvedValue(existingLesson("ai_edited"));

    const refused = await generateLessonAction("m1", { regenerateLessonId: "lesson-1" });
    expect(refused).toEqual({ ok: false, error: "needsOverwriteConfirm" });
    expect(chatJSON).not.toHaveBeenCalled();

    const allowed = await generateLessonAction("m1", { regenerateLessonId: "lesson-1", overwriteEdited: true });
    expect(allowed).toEqual({ ok: true, lessonId: "lesson-1" });
    expect(updateLesson).toHaveBeenCalledWith("lesson-1", LESSON_RESULT, "ai", false);
  });

  it("keeps an edit saved while unconfirmed regeneration waits for AI", async () => {
    const db = createTestDb();
    try {
      const provider = createD1DataProvider({
        client: new D1Client({ accountId: "test", databaseId: "test", apiToken: "test" }, sqliteTransport(db)),
        resolveUser: async () => ({ userId: "student", displayName: "Test student" }),
      });
      const course = await provider.createCourse({ name: "Series", goal: "", color: "primary" });
      const material = await provider.createMaterial({ courseId: course.id, name: "Series", type: "paste", text: "Series", sizeBytes: 0 });
      const lesson = await provider.createLesson(material.id, LESSON_RESULT);
      getLesson.mockImplementationOnce(provider.getLesson);
      updateLesson.mockImplementationOnce(provider.updateLesson);
      getMaterialAnalyses.mockResolvedValue([{ ...ANALYSIS_ROW, materialId: material.id }]);
      const gateway = Promise.withResolvers<typeof LESSON_RESULT>();
      chatJSON.mockReturnValueOnce(gateway.promise);

      const regenerating = generateLessonAction(material.id, { regenerateLessonId: lesson.id });
      await vi.waitFor(() => expect(chatJSON).toHaveBeenCalledOnce());
      const edited = { ...LESSON_RESULT, sections: [{ ...LESSON_RESULT.sections[0], paragraphs: ["Saved in another tab"] }] };
      await provider.updateLesson(lesson.id, edited, "ai_edited");
      gateway.resolve(LESSON_RESULT);

      await expect(regenerating).resolves.toEqual({ ok: false, error: "needsOverwriteConfirm" });
      expect(await provider.getLesson(lesson.id)).toMatchObject({ source: "ai_edited", sections: edited.sections });
    } finally {
      db.close();
    }
  });

  it("opens the canonical lesson from a stale create button without spending an AI call or overwriting", async () => {
    getLessonForMaterial.mockResolvedValue(existingLesson("ai_edited"));

    expect(await generateLessonAction("m1")).toEqual({ ok: true, lessonId: "lesson-1" });
    expect(chatJSON).not.toHaveBeenCalled();
    expect(updateLesson).not.toHaveBeenCalled();
    expect(createLesson).not.toHaveBeenCalled();
  });

  it("regenerates the specific legacy lesson that was opened", async () => {
    getLessonForMaterial.mockResolvedValue(existingLesson("ai"));
    getLesson.mockResolvedValue({ ...existingLesson("ai"), id: "legacy-duplicate" });
    chatJSON.mockResolvedValue(LESSON_RESULT);

    expect(await generateLessonAction("m1", { regenerateLessonId: "legacy-duplicate" }))
      .toEqual({ ok: true, lessonId: "legacy-duplicate" });
    expect(updateLesson).toHaveBeenCalledWith("legacy-duplicate", LESSON_RESULT, "ai", true);
  });

  it("rejects regeneration of a lesson from another material", async () => {
    getLesson.mockResolvedValue({ ...existingLesson("ai"), materialId: "another-material" });

    expect(await generateLessonAction("m1", { regenerateLessonId: "lesson-1" }))
      .toEqual({ ok: false, error: "unknown" });
    expect(chatJSON).not.toHaveBeenCalled();
  });

  it("refuses to generate when the material has no analysis yet", async () => {
    getMaterialAnalyses.mockResolvedValue([]);

    const result = await generateLessonAction("m1");

    expect(result).toEqual({ ok: false, error: "noAnalysis" });
    expect(chatJSON).not.toHaveBeenCalled();
  });

  it("returns aiFailed and keeps the old lesson when the AI call fails", async () => {
    chatJSON.mockRejectedValue(new Error("AI provider returned 500: boom"));
    getLesson.mockResolvedValue(existingLesson("ai"));

    const result = await generateLessonAction("m1", { regenerateLessonId: "lesson-1" });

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
    expect(chatJSON.mock.calls[0][0].system).toContain("same language as the analysis content");
    expect(createFlashcards).toHaveBeenCalledWith("lesson-1", CARDS_RESULT.cards);
    expect(deleteAiFlashcardsByLesson).not.toHaveBeenCalled();
  });

  it("requests Vietnamese flashcard text directly from an English analysis", async () => {
    chatJSON.mockResolvedValue(CARDS_RESULT);
    getMaterialAnalyses.mockResolvedValue([{ ...ANALYSIS_ROW, summary: "A geometric series sums powers of a ratio." }]);

    expect(await generateFlashcardsAction("lesson-1", { generateInVietnamese: true })).toEqual({ ok: true });
    const { system, user } = chatJSON.mock.calls[0][0];
    expect(system).toMatch(/front.*back.*topic.*Vietnamese/i);
    expect(system).toContain("a Vietnamese label for the matching lesson section");
    expect(system).not.toContain("same language as the analysis content");
    expect(user).toContain("A geometric series sums powers of a ratio.");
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

const QUIZ_RESULT = {
  title: "Kiểm tra chuỗi số",
  questions: [
    { type: "mcq", prompt: "Q1?", options: ["a", "b"], answerIndex: 0, explanation: "e", topic: "t" },
    { type: "true_false", prompt: "Q2?", answer: true, explanation: "e", topic: "t" },
  ],
};


describe("generateQuizAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getMaterialAnalysisInput.mockResolvedValue(INPUT);
    getMaterialAnalyses.mockResolvedValue([ANALYSIS_ROW]);
    getLessonForMaterial.mockResolvedValue(null);
    createLesson.mockResolvedValue({ id: "lesson-9" });
    updateLesson.mockResolvedValue(undefined);
    getLesson.mockResolvedValue(lessonWithCourse());
    getQuizForLesson.mockResolvedValue(null);
    createQuiz.mockResolvedValue({ id: "quiz-9" });
    updateQuiz.mockResolvedValue(true);
  });

  it("creates a quiz from the analysis via the gateway", async () => {
    chatJSON.mockResolvedValue(QUIZ_RESULT);

    const result = await generateQuizAction("lesson-1");

    expect(result).toEqual({ ok: true, quizId: "quiz-9" });
    expect(createQuiz).toHaveBeenCalledTimes(1);
    expect(chatJSON.mock.calls[0][0].system).toContain("same language as the analysis content");
    // the raw AI result goes to the provider; ids are assigned there
    const [lessonId, payload] = createQuiz.mock.calls[0];
    expect(lessonId).toBe("lesson-1");
    expect(payload.title).toBe("Kiểm tra chuỗi số");
    expect(payload.questions).toHaveLength(2);
  });

  it("regenerates an unedited quiz in place with source ai", async () => {
    chatJSON.mockResolvedValue(QUIZ_RESULT);
    getQuizForLesson.mockResolvedValue({ id: "quiz-1", version: 0, source: "ai", title: "Cũ", courseId: "c1", materialId: "m1", questions: [] });

    const result = await generateQuizAction("lesson-1");

    expect(result).toEqual({ ok: true, quizId: "quiz-1" });
    expect(updateQuiz).toHaveBeenCalledTimes(1);
    const [quizId, questions, source, version] = updateQuiz.mock.calls[0];
    expect(quizId).toBe("quiz-1");
    expect(source).toBe("ai");
    expect(version).toBe(0);
    expect(questions.every((q: { id: string }) => typeof q.id === "string" && q.id.length > 0)).toBe(true);
  });

  it("regenerates an edited quiz only with the explicit overwrite flag", async () => {
    chatJSON.mockResolvedValue(QUIZ_RESULT);
    getQuizForLesson.mockResolvedValue({ id: "quiz-1", version: 1, source: "ai_edited", title: "Cũ", courseId: "c1", materialId: "m1", questions: [] });

    const refused = await generateQuizAction("lesson-1", { generateInVietnamese: true });
    expect(refused).toEqual({ ok: false, error: "needsOverwriteConfirm" });
    expect(chatJSON).not.toHaveBeenCalled();

    const allowed = await generateQuizAction("lesson-1", { generateInVietnamese: true, overwriteEdited: true });
    expect(allowed).toEqual({ ok: true, quizId: "quiz-1" });
    expect(updateQuiz).toHaveBeenCalledWith("quiz-1", expect.any(Array), "ai", 1, QUIZ_RESULT.title);
    const { system } = chatJSON.mock.calls[0][0];
    expect(system).toMatch(/prompt.*options.*explanation.*Vietnamese/i);
    expect(system).toMatch(/answerIndex.*zero-based/i);
    expect(system).toMatch(/true_false.*boolean/i);
    expect(system).toMatch(/acceptedAnswers.*Vietnamese.*formulas/i);
    expect(system).not.toContain("same language as the analysis content");
  });

  it("refuses to overwrite a quiz changed while regeneration was running", async () => {
    chatJSON.mockResolvedValue(QUIZ_RESULT);
    getQuizForLesson.mockResolvedValue({ id: "quiz-1", version: 0, source: "ai" });
    updateQuiz.mockResolvedValue(false);

    expect(await generateQuizAction("lesson-1")).toEqual({ ok: false, error: "unknown" });
    expect(updateQuiz).toHaveBeenCalledWith("quiz-1", expect.any(Array), "ai", 0, undefined);
  });

  it("refuses to generate when the material has no analysis", async () => {
    getMaterialAnalyses.mockResolvedValue([]);

    const result = await generateQuizAction("lesson-1");

    expect(result).toEqual({ ok: false, error: "noAnalysis" });
    expect(chatJSON).not.toHaveBeenCalled();
  });

  it("keeps the old quiz untouched when the AI call fails", async () => {
    chatJSON.mockRejectedValue(new Error("AI provider returned 500: boom"));
    getQuizForLesson.mockResolvedValue({ id: "quiz-1", source: "ai", title: "Cũ", courseId: "c1", materialId: "m1", questions: [] });

    const result = await generateQuizAction("lesson-1");

    expect(result).toEqual({ ok: false, error: "aiFailed" });
    expect(updateQuiz).not.toHaveBeenCalled();
    expect(createQuiz).not.toHaveBeenCalled();
  });
});
