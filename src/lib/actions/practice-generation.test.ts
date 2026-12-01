import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { D1Client } from "../cloudflare/d1-client";
import { createD1DataProvider } from "../cloudflare/provider";
import { createTestDb, sqliteTransport } from "../cloudflare/sqlite-testing";
import { generateFlashcardsAction, generateQuizAction } from "./ai";
import { submitQuizAttemptAction } from "./quiz";

const { getDataProvider, chatJSON } = vi.hoisted(() => ({
  getDataProvider: vi.fn(), chatJSON: vi.fn(),
}));
vi.mock("@/lib/data-provider", () => ({ getDataProvider }));
vi.mock("@/lib/cloudflare/config", () => ({ isD1EnvPresent: () => true }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/ai/chat", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai/chat")>()), chatJSON,
}));

let db: ReturnType<typeof createTestDb>;
let provider: ReturnType<typeof createD1DataProvider>;

beforeEach(() => {
  db = createTestDb();
  provider = createD1DataProvider({
    client: new D1Client({ accountId: "test", databaseId: "test", apiToken: "test" }, sqliteTransport(db)),
    resolveUser: async () => ({ userId: "student", displayName: "Test student" }),
  });
  getDataProvider.mockReturnValue(provider);
});
afterEach(() => {
  db.close();
  vi.resetAllMocks();
});

async function seedEnglishLesson() {
  const course = await provider.createCourse({ name: "Calculus", goal: "", color: "primary" });
  const material = await provider.createMaterial({
    courseId: course.id, name: "Geometric series", type: "paste", sizeBytes: 0,
    text: "An infinite geometric series converges when the absolute value of its common ratio is less than one.",
  });
  await provider.upsertAnalysis(material.id, {
    summary: "Geometric series sum a sequence of terms with a common ratio.",
    topics: ["Geometric series"],
    keyConcepts: ["An infinite geometric series converges for |r| < 1"],
    keywords: ["common ratio"],
    reviewQuestions: ["When does a geometric series converge?"],
  });
  return provider.createLesson(material.id, {
    title: "Geometric series",
    summary: "The common ratio controls convergence.",
    estimatedMinutes: 10,
    sections: [{ heading: "Convergence", paragraphs: ["The common ratio is r."], keyPoints: ["|r| < 1"] }],
  });
}

it("replaces the AI cards in Vietnamese while preserving edited and manual cards and their reviews", async () => {
  const lesson = await seedEnglishLesson();
  await provider.createFlashcards(lesson.id, [
    { front: "Old AI card", back: "Old answer", topic: "Series" },
    { front: "Editable card", back: "Another answer", topic: "Series" },
  ]);
  await provider.createManualFlashcard(lesson.id, { front: "Manual card", back: "My answer", topic: "Series" });
  const oldCards = await provider.getLessonFlashcards(lesson.id);
  const edited = oldCards.find((card) => card.front === "Editable card")!;
  const manual = oldCards.find((card) => card.source === "manual")!;
  await provider.updateFlashcard(edited.id, { front: "Edited card", back: edited.back, topic: edited.topic });
  await provider.rateFlashcard(edited.id, "good");
  await provider.rateFlashcard(manual.id, "easy");

  const preserved = (await provider.getLessonFlashcards(lesson.id)).filter((card) => card.source !== "ai");
  expect(preserved).toHaveLength(2);
  expect(preserved.every((card) => card.srs.reps > 0)).toBe(true);
  chatJSON.mockImplementationOnce(({ schema }) => schema.parse({
    cards: [{ front: "Khi nào cấp số nhân hội tụ?", back: "Khi |r| < 1.", topic: "Hội tụ" }],
  }));
  expect(await generateFlashcardsAction(lesson.id, { generateInVietnamese: true })).toEqual({ ok: true });
  const updated = await provider.getLessonFlashcards(lesson.id);
  expect(updated.filter((card) => card.source !== "ai")).toEqual(preserved);
  expect(updated.filter((card) => card.source === "ai")).toEqual([
    expect.objectContaining({ front: "Khi nào cấp số nhân hội tụ?", back: "Khi |r| < 1.", source: "ai" }),
  ]);
  expect(updated.map((card) => card.id)).not.toContain(oldCards.find((card) => card.front === "Old AI card")!.id);
});

it("scores all Vietnamese quiz types and rejects a stale attempt after confirmed regeneration", async () => {
  const lesson = await seedEnglishLesson();
  const quiz = await provider.createQuiz(lesson.id, {
    title: "Series quiz",
    questions: [{ type: "true_false", prompt: "The common ratio is r.", answer: true, explanation: "r denotes the ratio.", topic: "" }],
  });
  expect(await provider.updateQuiz(quiz.id, quiz.questions, "ai_edited", quiz.version)).toBe(true);
  const opened = await provider.getQuiz(quiz.id);
  expect(await submitQuizAttemptAction(opened.id, opened.version, ["true"], 65_000)).toMatchObject({
    ok: true, attempt: { scorePct: 100 },
  });
  const priorAttempts = () => db.prepare("select * from quiz_attempts").all();
  const xp = () => db.prepare("select * from xp_ledger").all();
  const attemptsBefore = priorAttempts();
  const xpBefore = xp();
  expect(attemptsBefore).toHaveLength(1);
  expect(xpBefore).toHaveLength(1);

  expect(await generateQuizAction(lesson.id, { generateInVietnamese: true })).toEqual({
    ok: false, error: "needsOverwriteConfirm",
  });
  expect(chatJSON).not.toHaveBeenCalled();
  chatJSON.mockImplementationOnce(({ schema }) => schema.parse({
    title: "Kiểm tra chuỗi hình học",
    questions: [
      { type: "mcq", prompt: "Điều kiện hội tụ là gì?", options: ["Mọi công bội", "Chỉ khi r = 1", "Khi |r| < 1"], answerIndex: 2, explanation: "Độ lớn của công bội phải nhỏ hơn 1.", topic: "Hội tụ" },
      { type: "true_false", prompt: "Chuỗi luôn hội tụ khi r = 2.", answer: false, explanation: "Công bội có độ lớn lớn hơn 1.", topic: "Hội tụ" },
      { type: "fill", prompt: "Trong aₙ = arⁿ⁻¹, r là ___.", acceptedAnswers: ["công bội", "tỉ số chung"], explanation: "r là tỉ số giữa hai số hạng liên tiếp.", topic: "Công bội" },
    ],
  }));
  expect(await generateQuizAction(lesson.id, { generateInVietnamese: true, overwriteEdited: true }))
    .toEqual({ ok: true, quizId: opened.id });
  const updated = await provider.getQuiz(opened.id);
  expect(updated.title).toBe("Kiểm tra chuỗi hình học");
  expect(updated.version).toBe(opened.version + 1);
  expect(updated.source).toBe("ai");
  expect(updated.questions.map((question) => question.type)).toEqual(["mcq", "true_false", "fill"]);

  expect(await submitQuizAttemptAction(opened.id, opened.version, ["true"], 65_000)).toEqual({
    ok: false, error: "quizChanged",
  });
  expect(priorAttempts()).toEqual(attemptsBefore);
  expect(xp()).toEqual(xpBefore);
  expect((await provider.getCourse(lesson.courseId)).accuracyPct).toBe(100);

  for (const answers of [
    ["2", "false", " CÔNG  BỘI ".normalize("NFD")],
    ["2", "false", "tỉ số chung"],
  ]) {
    expect(await submitQuizAttemptAction(updated.id, updated.version, answers)).toMatchObject({
      ok: true, attempt: { scorePct: 100, correctCount: 3 },
    });
  }
  expect(await submitQuizAttemptAction(updated.id, updated.version, ["0", "true", "cong boi"])).toMatchObject({
    ok: true, attempt: { scorePct: 0, correctCount: 0 },
  });
});
