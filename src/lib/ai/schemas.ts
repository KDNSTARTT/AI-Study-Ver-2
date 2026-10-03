// Zod schemas for every AI content type. AI output must pass the matching
// schema here before it may reach the database; shapes mirror the app types
// in src/lib/types.ts and the jsonb columns in 0001_init.sql so provider
// writes map without restructuring.

import { z } from "zod";

// ---------- material analysis (material_analyses) ----------

export const analysisSchema = z.object({
  summary: z.string().min(1),
  topics: z.array(z.string().min(1)).min(1),
  keyConcepts: z.array(z.string().min(1)).min(1),
  keywords: z.array(z.string().min(1)).min(1),
  reviewQuestions: z.array(z.string().min(1)).min(1),
});

export type AnalysisResult = z.infer<typeof analysisSchema>;

// ---------- lesson (lessons.sections) ----------

export const lessonSectionSchema = z.object({
  heading: z.string().min(1),
  paragraphs: z.array(z.string().min(1)).min(1),
  keyPoints: z.array(z.string().min(1)).min(1),
});

export const lessonSchema = z.object({
  title: z.string().min(1),
  summary: z.string().min(1),
  estimatedMinutes: z.number().int().positive(),
  sections: z.array(lessonSectionSchema).min(1),
});

export type LessonResult = z.infer<typeof lessonSchema>;

// ---------- flashcards (flashcards rows) ----------

export const flashcardsSchema = z.object({
  cards: z
    .array(
      z.object({
        front: z.string().min(1),
        back: z.string().min(1),
        topic: z.string().default(""),
      }),
    )
    .min(1),
});

export type FlashcardsResult = z.infer<typeof flashcardsSchema>;

// ---------- quiz (quizzes.questions) ----------

const questionBase = {
  prompt: z.string().min(1),
  explanation: z.string().default(""),
  topic: z.string().default(""),
};

export const quizSchema = z
  .object({
    title: z.string().min(1),
    questions: z
      .array(
        z.discriminatedUnion("type", [
          z.object({
            type: z.literal("mcq"),
            ...questionBase,
            options: z.array(z.string().min(1)).min(2),
            answerIndex: z.number().int().min(0),
          }),
          z.object({
            type: z.literal("true_false"),
            ...questionBase,
            answer: z.boolean(),
          }),
          z.object({
            type: z.literal("fill"),
            ...questionBase,
            acceptedAnswers: z.array(z.string().min(1)).min(1),
          }),
        ]),
      )
      .min(1),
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
