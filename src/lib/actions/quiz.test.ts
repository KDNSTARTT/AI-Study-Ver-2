import { beforeEach, describe, expect, it, vi } from "vitest";

import { submitQuizAttemptAction, updateQuizQuestionsAction } from "./quiz";

const { getQuiz, updateQuiz, insertQuizAttempt, recomputeGaps, recordStudySession, awardXp } =
  vi.hoisted(() => ({
    getQuiz: vi.fn(),
    updateQuiz: vi.fn(),
    insertQuizAttempt: vi.fn(),
    recomputeGaps: vi.fn(),
    recordStudySession: vi.fn(),
    awardXp: vi.fn(),
  }));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/lib/data-provider", () => ({
  getDataProvider: () => ({
    getQuiz,
    updateQuiz,
    insertQuizAttempt,
    recomputeGaps,
    recordStudySession,
    awardXp,
  }),
}));

const QUIZ = {
  id: "quiz-1",
  courseId: "c1",
  lessonId: "l1",
  title: "Kiểm tra chuỗi số",
  questions: [
    { id: "qa", type: "mcq", prompt: "Q1?", options: ["đúng", "sai"], answerIndex: 0, explanation: "e", topic: "t" },
    { id: "qb", type: "true_false", prompt: "Q2?", explanation: "e", topic: "t", answer: true },
    { id: "qc", type: "fill", prompt: "Q3?", explanation: "e", topic: "t", acceptedAnswers: ["2"] },
  ],
  source: "ai",
} as const;

describe("updateQuizQuestionsAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getQuiz.mockResolvedValue(QUIZ);
    updateQuiz.mockResolvedValue(undefined);
  });

  it("saves edited questions and flips the source to ai_edited", async () => {
    const edited = [
      { id: "qa", type: "mcq", prompt: "Sửa?", options: ["đúng", "sai"], answerIndex: 1, explanation: "e", topic: "t" },
    ];

    const result = await updateQuizQuestionsAction("quiz-1", edited);

    expect(result).toEqual({ ok: true });
    expect(updateQuiz).toHaveBeenCalledWith("quiz-1", edited, "ai_edited");
  });

  it("rejects an mcq whose answerIndex is outside the options without writing", async () => {
    const bad = [
      { id: "qa", type: "mcq", prompt: "Sửa?", options: ["đúng", "sai"], answerIndex: 5, explanation: "e", topic: "t" },
    ];

    const result = await updateQuizQuestionsAction("quiz-1", bad);

    expect(result).toEqual({ ok: false, error: "invalidQuestions" });
    expect(updateQuiz).not.toHaveBeenCalled();
  });

  it("rejects questions without ids without writing", async () => {
    const result = await updateQuizQuestionsAction("quiz-1", [
      { type: "true_false", prompt: "Q?", explanation: "", topic: "", answer: true },
    ]);

    expect(result).toEqual({ ok: false, error: "invalidQuestions" });
    expect(updateQuiz).not.toHaveBeenCalled();
  });

  it("returns unknown when the quiz does not exist", async () => {
    getQuiz.mockRejectedValue(new Error("Quiz not found: nope"));

    const result = await updateQuizQuestionsAction("nope", [
      { id: "qa", type: "true_false", prompt: "Q?", explanation: "e", topic: "t", answer: true },
    ]);

    expect(result).toEqual({ ok: false, error: "unknown" });
    expect(updateQuiz).not.toHaveBeenCalled();
  });
});

describe("submitQuizAttemptAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getQuiz.mockResolvedValue(QUIZ);
    insertQuizAttempt.mockResolvedValue({
      id: "attempt-1",
      quizId: "quiz-1",
      courseId: "c1",
      scorePct: 67,
      correctCount: 2,
      totalCount: 3,
      perQuestion: [],
      completedAt: "2025-01-08T10:00:00.000Z",
    });
    recomputeGaps.mockResolvedValue(undefined);
    recordStudySession.mockResolvedValue({
      id: "s1",
      courseId: "c1",
      kind: "quiz",
      startedAt: "2025-01-08T09:50:00.000Z",
      minutes: 5,
    });
    awardXp.mockResolvedValue(undefined);
  });

  it("scores the answers server-side and records the attempt", async () => {
    const result = await submitQuizAttemptAction("quiz-1", ["0", "false", "2"]);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.attempt.scorePct).toBe(67);
      expect(result.attempt.correctCount).toBe(2);
      expect(result.attempt.totalCount).toBe(3);
    }
    expect(insertQuizAttempt).toHaveBeenCalledWith({
      quizId: "quiz-1",
      courseId: "c1",
      scorePct: 67,
      correctCount: 2,
      totalCount: 3,
      perQuestion: [
        { questionId: "qa", given: "0", correct: true, topic: "t" },
        { questionId: "qb", given: "false", correct: false, topic: "t" },
        { questionId: "qc", given: "2", correct: true, topic: "t" },
      ],
    });
  });

  it("recomputes the course gaps after the attempt is recorded", async () => {
    await submitQuizAttemptAction("quiz-1", ["0", "false", "2"]);

    expect(recomputeGaps).toHaveBeenCalledWith("c1");
    expect(insertQuizAttempt.mock.invocationCallOrder[0]).toBeLessThan(
      recomputeGaps.mock.invocationCallOrder[0],
    );
  });

  it("still returns the attempt when the gap recompute fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    recomputeGaps.mockRejectedValue(new Error("boom"));

    const result = await submitQuizAttemptAction("quiz-1", ["0", "false", "2"]);

    expect(result).toEqual({ ok: true, attempt: expect.objectContaining({ id: "attempt-1" }) });
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("records a measured study session for the submitted quiz", async () => {
    await submitQuizAttemptAction("quiz-1", ["0", "false", "2"], 5 * 60_000);

    expect(recordStudySession).toHaveBeenCalledWith({
      kind: "quiz",
      elapsedMs: 5 * 60_000,
      courseId: "c1",
    });
    expect(insertQuizAttempt.mock.invocationCallOrder[0]).toBeLessThan(
      recordStudySession.mock.invocationCallOrder[0],
    );
  });

  it("awards the quiz XP once, keyed to the recorded session", async () => {
    await submitQuizAttemptAction("quiz-1", ["0", "false", "2"], 5 * 60_000);

    expect(awardXp).toHaveBeenCalledTimes(1);
    expect(awardXp).toHaveBeenCalledWith({ source: "quiz", eventKey: "session:s1" });
  });

  it("still returns the attempt when the session write fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    recordStudySession.mockRejectedValue(new Error("boom"));

    const result = await submitQuizAttemptAction("quiz-1", ["0", "false", "2"], 60_000);

    expect(result).toEqual({ ok: true, attempt: expect.objectContaining({ id: "attempt-1" }) });
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
    expect(awardXp).not.toHaveBeenCalled();
  });

  it("does not record a session or award XP without a positive elapsed duration", async () => {
    await submitQuizAttemptAction("quiz-1", ["0", "false", "2"]);
    await submitQuizAttemptAction("quiz-1", ["0", "false", "2"], -60_000);

    expect(recordStudySession).not.toHaveBeenCalled();
    expect(awardXp).not.toHaveBeenCalled();
  });

  it("scores null answers as incorrect", async () => {
    await submitQuizAttemptAction("quiz-1", [null, null, null]);

    // the computed score goes into the recorded attempt (the mock returns a fixed body)
    expect(insertQuizAttempt).toHaveBeenCalledWith(
      expect.objectContaining({ correctCount: 0, scorePct: 0, totalCount: 3 }),
    );
  });

  it("returns unknown when the quiz does not exist", async () => {
    getQuiz.mockRejectedValue(new Error("Quiz not found: nope"));

    const result = await submitQuizAttemptAction("nope", ["0"]);

    expect(result).toEqual({ ok: false, error: "unknown" });
    expect(insertQuizAttempt).not.toHaveBeenCalled();
  });
});
