"use server";

import { revalidatePath } from "next/cache";

import { chatJSON } from "@/lib/ai/chat";
import { buildFlashcardsMessages, buildQuizMessages, type LessonOutline } from "@/lib/ai/prompts";
import { flashcardsSchema, quizSchema } from "@/lib/ai/schemas";
import { findGapSource } from "@/lib/gaps";
import { mockCannedFlashcards, mockCannedQuiz } from "@/lib/mock/data";
import { isD1EnvPresent } from "@/lib/cloudflare/config";
import { getDataProvider } from "@/lib/data-provider";
import type { GapStatus, KnowledgeGap, Lesson, MaterialAnalysis } from "@/lib/types";

const MAX_ERROR_MESSAGE = 300;

const STATUSES: GapStatus[] = ["open", "mastered"];

export async function setGapStatusAction(
  gapId: string,
  status: string,
): Promise<{ ok: boolean }> {
  const id = String(gapId ?? "").trim();
  if (!id || !STATUSES.includes(status as GapStatus)) return { ok: false };
  await getDataProvider().setGapStatus(id, status as GapStatus);
  revalidatePath("/review");
  revalidatePath("/progress");
  return { ok: true };
}

export type GenerateFromGapError =
  | "unknown"
  | "noSource"
  | "cardsExist"
  | "quizExists"
  | "aiFailed";

export type GenerateCardsFromGapResult =
  | { ok: true; count: number }
  | { ok: false; error: GenerateFromGapError };

export type GenerateQuizFromGapResult =
  | { ok: true; quizId: string }
  | { ok: false; error: GenerateFromGapError };

interface GapContext {
  gap: KnowledgeGap;
  lesson: Lesson;
  analysis: MaterialAnalysis;
  outline: LessonOutline;
}

/**
 * The gap-to-source rule: generation only happens from an analyzed material
 * of the gap's course whose analysis matches the gap topic (see
 * `findGapSource`), through that material's lesson — the Phase 3 pattern of
 * generating from the analysis, never from a bare topic string. A missing
 * source resolves to "noSource"; a failed provider READ resolves to
 * "unknown" — the wrong cause must not produce the wrong conclusion, so the
 * AI is only ever called after reads succeeded and the source truly matched.
 */
async function resolveGapSource(
  provider: ReturnType<typeof getDataProvider>,
  gapId: string,
): Promise<GapContext | GenerateFromGapError> {
  const gap = await provider.getGap(gapId).catch(() => null);
  if (!gap) return "unknown";

  let materials;
  let analyses;
  try {
    materials = await provider.getMaterials(gap.courseId);
    analyses = await provider.getMaterialAnalyses(gap.courseId);
  } catch {
    return "unknown";
  }
  const match = findGapSource({ topic: gap.topic, materials, analyses });
  if (!match) return "noSource";

  let lesson;
  try {
    lesson = await provider.getLessonForMaterial(match.materialId);
  } catch {
    return "unknown";
  }
  if (!lesson) return "noSource";

  return {
    gap,
    lesson,
    analysis: match.analysis,
    outline: {
      title: lesson.title,
      summary: lesson.summary,
      sections: lesson.sections.map((section) => ({
        heading: section.heading,
        keyPoints: section.keyPoints,
      })),
    },
  };
}

/** Generates topic-scoped practice cards from a gap and appends them to the matched lesson deck. */
export async function generateCardsFromGapAction(
  gapId: string,
): Promise<GenerateCardsFromGapResult> {
  const id = String(gapId ?? "").trim();
  if (!id) return { ok: false, error: "unknown" };

  const provider = getDataProvider();
  const context = await resolveGapSource(provider, id);
  if (typeof context === "string") return { ok: false, error: context };

  const topic = context.gap.topic.trim();

  // Appending the same topic twice would bloat the deck; one topic batch is
  // enough — further deck work happens on the lesson page (Phase 3 rules).
  const existingCards = await provider.getLessonFlashcards(context.lesson.id).catch(() => null);
  if (existingCards === null) return { ok: false, error: "unknown" };
  if (
    existingCards.some(
      (card) => card.topic.trim().toLowerCase() === topic.toLowerCase(),
    )
  ) {
    return { ok: false, error: "cardsExist" };
  }

  let cards;
  try {
    if (isD1EnvPresent()) {
      const { system, user } = buildFlashcardsMessages(context.analysis, context.outline, {
        topic: context.gap.topic,
      });
      cards = await chatJSON({ system, user, schema: flashcardsSchema });
    } else {
      // Mock mode: canned content after a short delay so the flow stays walkable.
      await new Promise((resolve) => setTimeout(resolve, 1200));
      cards = mockCannedFlashcards(context.gap.topic);
    }
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).slice(
      0,
      MAX_ERROR_MESSAGE,
    );
    console.error(`[generateCardsFromGapAction] AI call failed for gap ${id}: ${message}`);
    return { ok: false, error: "aiFailed" };
  }

  // Cards are pinned to the gap topic so the "practice this topic" filter
  // finds them regardless of the model's own topic wording.
  const scoped = cards.cards.map((card) => ({ ...card, topic }));
  await provider.createFlashcards(context.lesson.id, scoped);

  revalidatePath("/review");
  revalidatePath("/review/flashcards");
  revalidatePath(`/lessons/${context.lesson.id}`);
  return { ok: true, count: scoped.length };
}

/** Generates a topic-scoped quiz from a gap; the matched lesson must not have one yet. */
export async function generateQuizFromGapAction(
  gapId: string,
): Promise<GenerateQuizFromGapResult> {
  const id = String(gapId ?? "").trim();
  if (!id) return { ok: false, error: "unknown" };

  const provider = getDataProvider();
  const context = await resolveGapSource(provider, id);
  if (typeof context === "string") return { ok: false, error: context };

  // One quiz per lesson (Phase 3 contract): a topic quiz cannot coexist with
  // the lesson's quiz, so surface the conflict instead of overwriting.
  const existing = await provider.getQuizForLesson(context.lesson.id).catch(() => null);
  if (existing) return { ok: false, error: "quizExists" };

  let quiz;
  try {
    if (isD1EnvPresent()) {
      const { system, user } = buildQuizMessages(context.analysis, context.outline, {
        topic: context.gap.topic,
      });
      quiz = await chatJSON({ system, user, schema: quizSchema });
    } else {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      quiz = mockCannedQuiz(context.gap.topic);
    }
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).slice(
      0,
      MAX_ERROR_MESSAGE,
    );
    console.error(`[generateQuizFromGapAction] AI call failed for gap ${id}: ${message}`);
    return { ok: false, error: "aiFailed" };
  }

  const topic = context.gap.topic.trim();
  const created = await provider.createQuiz(context.lesson.id, {
    title: quiz.title,
    questions: quiz.questions.map((question) => ({ ...question, topic })),
  });

  revalidatePath("/review");
  revalidatePath(`/lessons/${context.lesson.id}`);
  revalidatePath(`/quiz/${created.id}`);
  return { ok: true, quizId: created.id };
}
