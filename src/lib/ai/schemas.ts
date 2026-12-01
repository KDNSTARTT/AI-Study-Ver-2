// Zod schemas for every AI content type. AI output must pass the matching
// schema here before it may reach the database; shapes mirror the app types
// in src/lib/types.ts and the jsonb columns in 0001_init.sql so provider
// writes map without restructuring.

import { z } from "zod";

// ---------- material analysis (material_analyses) ----------

// Size caps (audit F3): generous ceilings above any legitimate AI output —
// the prompts ask for 12-20 cards and 6-8 questions — so a malformed or
// hostile reply cannot push megabytes of jsonb into the database.
export const analysisSchema = z.object({
  summary: z.string().min(1).max(8_000),
  topics: z.array(z.string().min(1).max(200)).min(1).max(24),
  keyConcepts: z.array(z.string().min(1).max(300)).min(1).max(24),
  keywords: z.array(z.string().min(1).max(100)).min(1).max(40),
  reviewQuestions: z.array(z.string().min(1).max(500)).min(1).max(24),
});

export type AnalysisResult = z.infer<typeof analysisSchema>;

// ---------- lesson (lessons.sections) ----------

export const lessonSectionSchema = z.object({
  heading: z.string().min(1).max(300),
  paragraphs: z.array(z.string().min(1).max(4_000)).min(1).max(20),
  keyPoints: z.array(z.string().min(1).max(400)).min(1).max(12),
});

export const lessonSectionsSchema = z.array(lessonSectionSchema).min(1).max(12);

export const lessonSchema = z.object({
  title: z.string().min(1).max(300),
  summary: z.string().min(1).max(4_000),
  estimatedMinutes: z.number().int().positive().max(600),
  sections: lessonSectionsSchema,
});

export type LessonResult = z.infer<typeof lessonSchema>;

// ---------- flashcards (flashcards rows) ----------

export const flashcardSchema = z.object({
  front: z.string().min(1).max(1_000),
  back: z.string().min(1).max(2_000),
  topic: z.string().max(200).default(""),
});

export const flashcardsSchema = z.object({
  cards: z
    .array(
      flashcardSchema,
    )
    .min(1)
    .max(40),
});

export type FlashcardsResult = z.infer<typeof flashcardsSchema>;

// ---------- quiz (quizzes.questions) ----------

export const mcqQuestionSchema = z.object({
  type: z.literal("mcq"),
  prompt: z.string().min(1).max(2_000),
  explanation: z.string().max(2_000).default(""),
  topic: z.string().max(200).default(""),
  options: z.array(z.string().min(1).max(500)).min(2).max(6),
  answerIndex: z.number().int().min(0),
});

export const trueFalseQuestionSchema = z.object({
  type: z.literal("true_false"),
  prompt: z.string().min(1).max(2_000),
  explanation: z.string().max(2_000).default(""),
  topic: z.string().max(200).default(""),
  answer: z.boolean(),
});

export const fillQuestionSchema = z.object({
  type: z.literal("fill"),
  prompt: z.string().min(1).max(2_000),
  explanation: z.string().max(2_000).default(""),
  topic: z.string().max(200).default(""),
  acceptedAnswers: z.array(z.string().min(1).max(500)).min(1).max(6),
});

export const quizSchema = z
  .object({
    title: z.string().min(1).max(300),
    questions: z
      .array(
        z.discriminatedUnion("type", [
          mcqQuestionSchema,
          trueFalseQuestionSchema,
          fillQuestionSchema,
        ]),
      )
      .min(1)
      .max(20),
  })
  .superRefine((quiz, ctx) => {
    quiz.questions.forEach((question, index) => {
      if (question.type === "mcq" && question.answerIndex >= question.options.length) {
        ctx.addIssue({
          code: "custom",
          path: ["questions", index, "answerIndex"],
          message: "answerIndex must point at one of the options",
        });
      }
    });
  });

export type QuizResult = z.infer<typeof quizSchema>;

// ---------- library upload review (phase 9c) ----------

// The two-layer gate's second layer: a TEXT-LEVEL quality verdict (not a
// copyright filter). The reason is user-facing content and is always written
// in Vietnamese (the upload dialog is Vietnamese); the title follows the
// document's own language.
export const libraryReviewSchema = z.object({
  verdict: z.enum(["accept", "reject"]),
  reason: z.string().min(1).max(1_000),
  suggestedTitle: z.string().min(1).max(200),
  suggestedSubject: z.string().min(1).max(200),
});

export type LibraryReviewResult = z.infer<typeof libraryReviewSchema>;
