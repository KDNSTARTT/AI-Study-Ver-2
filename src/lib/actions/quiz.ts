"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  fillQuestionSchema,
  mcqQuestionSchema,
  trueFalseQuestionSchema,
} from "@/lib/ai/schemas";
import { isAnswerCorrect } from "@/lib/quiz";
import { getDataProvider } from "@/lib/data-provider";
import { xpEventKey } from "@/lib/gamification";
import type { QuizAttempt } from "@/lib/types";

export type UpdateQuizQuestionsActionError = "invalidQuestions" | "unknown";

export type UpdateQuizQuestionsActionResult =
  | { ok: true }
  | { ok: false; error: UpdateQuizQuestionsActionError };

/** Same question shapes as the AI schema, plus the id the runner keys answers by. */
const editableQuestionSchema = z.discriminatedUnion("type", [
  mcqQuestionSchema.extend({ id: z.string().min(1) }),
  trueFalseQuestionSchema.extend({ id: z.string().min(1) }),
  fillQuestionSchema.extend({ id: z.string().min(1) }),
]);

const questionsSchema = z
  .array(editableQuestionSchema)
  .min(1)
  .superRefine((questions, ctx) => {
    questions.forEach((question, index) => {
      if (question.type === "mcq" && question.answerIndex >= question.options.length) {
        ctx.addIssue({
          code: "custom",
          path: [index, "answerIndex"],
          message: "answerIndex must point at one of the options",
        });
      }
    });
  });

/**
 * Saves the user's question edits: rewrites the questions jsonb (ids preserved
 * so past attempts keep pointing at the same questions) and flips the
 * row-level source to "ai_edited". Title passes through unchanged.
 */
export async function updateQuizQuestionsAction(
  quizId: string,
  questions: unknown[],
): Promise<UpdateQuizQuestionsActionResult> {
  const id = String(quizId ?? "").trim();
  if (!id) return { ok: false, error: "unknown" };

  const parsed = questionsSchema.safeParse(questions);
  if (!parsed.success) return { ok: false, error: "invalidQuestions" };

  const provider = getDataProvider();
  let courseId: string;
  try {
    const quiz = await provider.getQuiz(id);
    courseId = quiz.courseId;
    await provider.updateQuiz(id, parsed.data, "ai_edited");
  } catch {
    return { ok: false, error: "unknown" };
  }

  revalidatePath(`/quiz/${id}`);
  revalidatePath(`/courses/${courseId}`);
  return { ok: true };
}

export type SubmitQuizAttemptActionResult =
  | { ok: true; attempt: QuizAttempt }
  | { ok: false; error: "unknown" };

/**
 * Scores the submitted answers server-side (the client value is display-only),
 * records the append-only attempt and returns it for the summary. The client's
 * measured elapsedMs (untrusted) becomes a clamped study-session row; both the
 * gap recompute and the session write are best-effort — the attempt itself is
 * already recorded and must not be reported as failed because of them.
 */
export async function submitQuizAttemptAction(
  quizId: string,
  answers: (string | null)[],
  elapsedMs?: number,
): Promise<SubmitQuizAttemptActionResult> {
  const id = String(quizId ?? "").trim();
  if (!id) return { ok: false, error: "unknown" };

  const provider = getDataProvider();
  try {
    const quiz = await provider.getQuiz(id);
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
      courseId: quiz.courseId,
      scorePct,
      correctCount,
      totalCount,
      perQuestion,
    });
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
    return { ok: true, attempt };
  } catch {
    return { ok: false, error: "unknown" };
  }
}
