"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  fillQuestionSchema,
  mcqQuestionSchema,
  trueFalseQuestionSchema,
} from "@/lib/ai/schemas";
import { isAnswerCorrect } from "@/lib/quiz";
import { QUIZ_QUESTION_LIMIT } from "@/lib/constants";
import { getDataProvider } from "@/lib/data-provider";
import { xpEventKey } from "@/lib/gamification";
import type { QuizAttempt } from "@/lib/types";

export type UpdateQuizQuestionActionError = "invalidQuestions" | "quizChanged" | "questionLimitReached" | "unknown";

export type UpdateQuizQuestionActionResult =
  | { ok: true }
  | { ok: false; error: UpdateQuizQuestionActionError };

const prompt = z.string().trim().min(1).max(2_000);
const answerText = z.string().trim().min(1).max(500);
const questionSchema = z.discriminatedUnion("type", [
  mcqQuestionSchema.extend({ prompt, options: z.array(answerText).min(2).max(6) }),
  trueFalseQuestionSchema.extend({ prompt }),
  fillQuestionSchema.extend({ prompt, acceptedAnswers: z.array(answerText).min(1).max(6) }),
]).refine(
  (question) => question.type !== "mcq" || question.answerIndex < question.options.length,
  { path: ["answerIndex"], message: "answerIndex must point at one of the options" },
);
const editableQuestionSchema = questionSchema.and(z.object({ id: z.string().min(1) }));
const versionSchema = z.number().int().nonnegative();

function revalidateQuiz(id: string, courseId: string) {
  revalidatePath(`/quiz/${id}`);
  revalidatePath(`/courses/${courseId}`);
}

export async function appendQuizQuestionAction(
  quizId: string,
  question: unknown,
): Promise<UpdateQuizQuestionActionResult> {
  const id = String(quizId ?? "").trim();
  if (!id) return { ok: false, error: "unknown" };
  const parsed = questionSchema.safeParse(question);
  if (!parsed.success) return { ok: false, error: "invalidQuestions" };

  const provider = getDataProvider();
  try {
    const quiz = await provider.getQuiz(id);
    if (quiz.questions.length >= QUIZ_QUESTION_LIMIT) return { ok: false, error: "questionLimitReached" };
    const saved = await provider.appendQuizQuestion(id, { ...parsed.data, id: randomUUID() });
    if (!saved) {
      const current = await provider.getQuiz(id);
      return { ok: false, error: current.questions.length >= QUIZ_QUESTION_LIMIT ? "questionLimitReached" : "unknown" };
    }
    revalidateQuiz(id, quiz.courseId);
    return { ok: true };
  } catch {
    return { ok: false, error: "unknown" };
  }
}

/**
 * Validates only the edited question. The rest come from the saved quiz,
 * including any legacy questions that predate the current validation rules.
 */
export async function updateQuizQuestionAction(
  quizId: string,
  quizVersion: number,
  question: unknown,
): Promise<UpdateQuizQuestionActionResult> {
  const id = String(quizId ?? "").trim();
  if (!id || !versionSchema.safeParse(quizVersion).success) return { ok: false, error: "unknown" };

  const parsed = editableQuestionSchema.safeParse(question);
  if (!parsed.success) return { ok: false, error: "invalidQuestions" };

  const provider = getDataProvider();
  let courseId: string;
  try {
    const quiz = await provider.getQuiz(id);
    if (quiz.version !== quizVersion) return { ok: false, error: "quizChanged" };
    const index = quiz.questions.findIndex((existing) => existing.id === parsed.data.id);
    if (index < 0) return { ok: false, error: "invalidQuestions" };
    const questions = [...quiz.questions];
    questions[index] = parsed.data;
    courseId = quiz.courseId;
    const source = quiz.source === "ai" ? "ai_edited" : quiz.source;
    if (!await provider.updateQuiz(id, questions, source, quizVersion)) {
      return { ok: false, error: "quizChanged" };
    }
  } catch {
    return { ok: false, error: "unknown" };
  }

  revalidateQuiz(id, courseId);
  return { ok: true };
}

export type SubmitQuizAttemptActionResult =
  | { ok: true; attempt: QuizAttempt }
  | { ok: false; error: "quizChanged" | "unknown" };

/**
 * Scores the submitted answers server-side (the client value is display-only),
 * records the append-only attempt and returns it for the summary. The client's
 * measured elapsedMs (untrusted) becomes a clamped study-session row; both the
 * gap recompute and the session write are best-effort — the attempt itself is
 * already recorded and must not be reported as failed because of them.
 */
export async function submitQuizAttemptAction(
  quizId: string,
  quizVersion: number,
  answers: (string | null)[],
  elapsedMs?: number,
): Promise<SubmitQuizAttemptActionResult> {
  const id = String(quizId ?? "").trim();
  if (!id) return { ok: false, error: "unknown" };
  if (!versionSchema.safeParse(quizVersion).success) return { ok: false, error: "quizChanged" };

  const provider = getDataProvider();
  try {
    const quiz = await provider.getQuiz(id);
    if (quiz.version !== quizVersion) return { ok: false, error: "quizChanged" };
    if (!Array.isArray(answers) || answers.length > quiz.questions.length ||
      answers.some((answer) => answer !== null && (typeof answer !== "string" || answer.length > 500))) {
      return { ok: false, error: "unknown" };
    }
    const perQuestion = quiz.questions.map((question, index) => {
      const given = answers[index] ?? "";
      return {
        questionId: question.id,
        given,
        correct: isAnswerCorrect(question, given),
        topic: question.topic,
      };
    });
    const correctCount = perQuestion.filter((item) => item.correct).length;
    const totalCount = quiz.questions.length;
    const scorePct = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;

    const attempt = await provider.insertQuizAttempt({
      quizId: id,
      quizVersion,
      courseId: quiz.courseId,
      scorePct,
      correctCount,
      totalCount,
      perQuestion,
    });
    if (!attempt) return { ok: false, error: "quizChanged" };
    try {
      await provider.recomputeGaps(quiz.courseId);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(
        `[submitQuizAttemptAction] gap recompute failed for course ${quiz.courseId}: ${message}`,
      );
    }
    const elapsed = Number(elapsedMs);
    if (Number.isFinite(elapsed) && elapsed > 0) {
      try {
        const session = await provider.recordStudySession({
          kind: "quiz",
          elapsedMs: elapsed,
          courseId: quiz.courseId,
        });
        await provider.awardXp({ source: "quiz", eventKey: xpEventKey(session.id) });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(
          `[submitQuizAttemptAction] session record or XP award failed for course ${quiz.courseId}: ${message}`,
        );
      }
    }
    revalidatePath(`/quiz/${id}`);
    revalidatePath("/plan");
    return { ok: true, attempt };
  } catch {
    return { ok: false, error: "unknown" };
  }
}
