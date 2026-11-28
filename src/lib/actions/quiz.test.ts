import { beforeEach, describe, expect, it, vi } from "vitest";

import { appendQuizQuestionAction, submitQuizAttemptAction, updateQuizQuestionAction } from "./quiz";

const { getQuiz, updateQuiz, appendQuizQuestion, insertQuizAttempt, recomputeGaps, recordStudySession, awardXp } =
  vi.hoisted(() => ({
    getQuiz: vi.fn(),
    updateQuiz: vi.fn(),
    appendQuizQuestion: vi.fn(),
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
    appendQuizQuestion,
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
  version: 0,
} as const;

describe("updateQuizQuestionAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getQuiz.mockResolvedValue(QUIZ);
    updateQuiz.mockResolvedValue(true);
  });

  it("edits one question without validating or normalizing an unchanged legacy question", async () => {
    const legacy = { ...QUIZ.questions[1], prompt: "   ", explanation: "  Original notes  " };
    const edited = { ...QUIZ.questions[0], prompt: "Updated question" };
    getQuiz.mockResolvedValue({ ...QUIZ, questions: [QUIZ.questions[0], legacy, QUIZ.questions[2]] });

    expect(await updateQuizQuestionAction(QUIZ.id, 0, edited))
      .toEqual({ ok: true });
    expect(updateQuiz).toHaveBeenCalledWith(QUIZ.id, [edited, legacy, QUIZ.questions[2]], "ai_edited", 0);
  });

  it("saves edited questions and flips the source to ai_edited", async () => {
    const edited = { ...QUIZ.questions[0], prompt: "Updated question", answerIndex: 1 };

    const result = await updateQuizQuestionAction("quiz-1", 0, edited);

    expect(result).toEqual({ ok: true });
    expect(updateQuiz).toHaveBeenCalledWith(
      "quiz-1", [edited, QUIZ.questions[1], QUIZ.questions[2]], "ai_edited", 0,
    );
  });

  it("rejects an mcq whose answerIndex is outside the options without writing", async () => {
    const bad = { ...QUIZ.questions[0], answerIndex: 5 };

    const result = await updateQuizQuestionAction("quiz-1", 0, bad);

    expect(result).toEqual({ ok: false, error: "invalidQuestions" });
    expect(updateQuiz).not.toHaveBeenCalled();
  });

  it("rejects questions without ids without writing", async () => {
    const result = await updateQuizQuestionAction("quiz-1", 0, {
      type: "true_false", prompt: "Q?", explanation: "", topic: "", answer: true,
    });

    expect(result).toEqual({ ok: false, error: "invalidQuestions" });
    expect(updateQuiz).not.toHaveBeenCalled();
  });

  it("returns unknown when the quiz does not exist", async () => {
    getQuiz.mockRejectedValue(new Error("Quiz not found: nope"));

    const result = await updateQuizQuestionAction("nope", 0, QUIZ.questions[0]);

    expect(result).toEqual({ ok: false, error: "unknown" });
    expect(updateQuiz).not.toHaveBeenCalled();
  });

  it("rejects replacing the question list or supplying a nonexistent question ID", async () => {
    for (const payload of [[...QUIZ.questions], { ...QUIZ.questions[0], id: "new-id" }]) {
      expect(await updateQuizQuestionAction(QUIZ.id, 0, payload))
        .toEqual({ ok: false, error: "invalidQuestions" });
    }
    expect(updateQuiz).not.toHaveBeenCalled();
  });
});

describe("appendQuizQuestionAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getQuiz.mockResolvedValue(QUIZ);
    appendQuizQuestion.mockResolvedValue(true);
  });

  it.each(QUIZ.questions)("accepts $type and assigns a new server-side id", async (question) => {
    expect(await appendQuizQuestionAction(QUIZ.id, question)).toEqual({ ok: true });
    expect(appendQuizQuestion).toHaveBeenCalledWith(QUIZ.id, { ...question, id: expect.any(String) });
    expect(appendQuizQuestion.mock.calls[0][1].id).not.toBe(question.id);
  });

  it.each([
    { ...QUIZ.questions[0], answerIndex: 2 },
    { ...QUIZ.questions[1], prompt: "   " },
    { ...QUIZ.questions[2], acceptedAnswers: ["   "] },
  ])("rejects invalid $type before writing", async (question) => {
    expect(await appendQuizQuestionAction(QUIZ.id, question))
      .toEqual({ ok: false, error: "invalidQuestions" });
    expect(appendQuizQuestion).not.toHaveBeenCalled();
  });

  it("returns a specific error when a quiz is full without attempting an append", async () => {
    const questions = Array.from({ length: 40 }, (_, index) => ({ ...QUIZ.questions[0], id: `q-${index}` }));
    getQuiz.mockResolvedValue({ ...QUIZ, questions });

    expect(await appendQuizQuestionAction(QUIZ.id, QUIZ.questions[1]))
      .toEqual({ ok: false, error: "questionLimitReached" });
    expect(appendQuizQuestion).not.toHaveBeenCalled();
  });

  it("reports the limit when a concurrent append used up the last slot", async () => {
    const questions = Array.from({ length: 40 }, (_, index) => ({ ...QUIZ.questions[0], id: `q-${index}` }));
    getQuiz.mockResolvedValueOnce({ ...QUIZ, questions: questions.slice(1) })
      .mockResolvedValueOnce({ ...QUIZ, questions, version: 1 });
    appendQuizQuestion.mockResolvedValueOnce(false);

    expect(await appendQuizQuestionAction(QUIZ.id, QUIZ.questions[1]))
      .toEqual({ ok: false, error: "questionLimitReached" });
    expect(appendQuizQuestion).toHaveBeenCalledOnce();
  });
});

describe("submitQuizAttemptAction", () => {
  it("rejects an oversized submitted answer before recording an attempt", async () => {
    expect(await submitQuizAttemptAction(QUIZ.id, 0, ["x".repeat(501)]))
      .toEqual({ ok: false, error: "unknown" });
    expect(insertQuizAttempt).not.toHaveBeenCalled();
  });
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
    const result = await submitQuizAttemptAction("quiz-1", 0, ["0", "false", "2"]);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.attempt.scorePct).toBe(67);
      expect(result.attempt.correctCount).toBe(2);
      expect(result.attempt.totalCount).toBe(3);
    }
    expect(insertQuizAttempt).toHaveBeenCalledWith({
      quizId: "quiz-1",
      quizVersion: 0,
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

  it("rejects a tab opened before a question was added, without recording activity", async () => {
    getQuiz.mockResolvedValue({
      ...QUIZ,
      version: 1,
      questions: [...QUIZ.questions, { ...QUIZ.questions[0], id: "qd" }],
    });

    expect(await submitQuizAttemptAction("quiz-1", 0, ["0", "true", "2"], 60_000))
      .toEqual({ ok: false, error: "quizChanged" });
    expect(insertQuizAttempt).not.toHaveBeenCalled();
    expect(recomputeGaps).not.toHaveBeenCalled();
    expect(recordStudySession).not.toHaveBeenCalled();
    expect(awardXp).not.toHaveBeenCalled();
  });

  it("rejects an edit that lands between scoring and the attempt insert", async () => {
    insertQuizAttempt.mockResolvedValue(null);

    expect(await submitQuizAttemptAction("quiz-1", 0, ["0", "true", "2"], 60_000))
      .toEqual({ ok: false, error: "quizChanged" });
    expect(insertQuizAttempt).toHaveBeenCalledOnce();
    expect(recomputeGaps).not.toHaveBeenCalled();
    expect(recordStudySession).not.toHaveBeenCalled();
    expect(awardXp).not.toHaveBeenCalled();
  });

  it("recomputes the course gaps after the attempt is recorded", async () => {
    await submitQuizAttemptAction("quiz-1", 0, ["0", "false", "2"]);

    expect(recomputeGaps).toHaveBeenCalledWith("c1");
    expect(insertQuizAttempt.mock.invocationCallOrder[0]).toBeLessThan(
      recomputeGaps.mock.invocationCallOrder[0],
    );
  });

  it("still returns the attempt when the gap recompute fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    recomputeGaps.mockRejectedValue(new Error("boom"));

    const result = await submitQuizAttemptAction("quiz-1", 0, ["0", "false", "2"]);

    expect(result).toEqual({ ok: true, attempt: expect.objectContaining({ id: "attempt-1" }) });
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("records a measured study session for the submitted quiz", async () => {
    await submitQuizAttemptAction("quiz-1", 0, ["0", "false", "2"], 5 * 60_000);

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
    await submitQuizAttemptAction("quiz-1", 0, ["0", "false", "2"], 5 * 60_000);

    expect(awardXp).toHaveBeenCalledTimes(1);
    expect(awardXp).toHaveBeenCalledWith({ source: "quiz", eventKey: "session:s1" });
  });

  it("still returns the attempt when the session write fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    recordStudySession.mockRejectedValue(new Error("boom"));

    const result = await submitQuizAttemptAction("quiz-1", 0, ["0", "false", "2"], 60_000);

    expect(result).toEqual({ ok: true, attempt: expect.objectContaining({ id: "attempt-1" }) });
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
    expect(awardXp).not.toHaveBeenCalled();
  });

  it("does not record a session or award XP without a positive elapsed duration", async () => {
    await submitQuizAttemptAction("quiz-1", 0, ["0", "false", "2"]);
    await submitQuizAttemptAction("quiz-1", 0, ["0", "false", "2"], -60_000);

    expect(recordStudySession).not.toHaveBeenCalled();
    expect(awardXp).not.toHaveBeenCalled();
  });

  it("scores null answers as incorrect", async () => {
    await submitQuizAttemptAction("quiz-1", 0, [null, null, null]);

    // the computed score goes into the recorded attempt (the mock returns a fixed body)
    expect(insertQuizAttempt).toHaveBeenCalledWith(
      expect.objectContaining({ correctCount: 0, scorePct: 0, totalCount: 3 }),
    );
  });

  it("returns unknown when the quiz does not exist", async () => {
    getQuiz.mockRejectedValue(new Error("Quiz not found: nope"));

    const result = await submitQuizAttemptAction("nope", 0, ["0"]);

    expect(result).toEqual({ ok: false, error: "unknown" });
    expect(insertQuizAttempt).not.toHaveBeenCalled();
  });
});
