"use server";

import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";

import { chatJSON } from "@/lib/ai/chat";
import {
  buildAnalysisMessages,
  buildFlashcardsMessages,
  buildLessonMessages,
  buildQuizMessages,
  prepareAnalysisInput,
} from "@/lib/ai/prompts";
import {
  analysisSchema,
  flashcardsSchema,
  lessonSchema,
  quizSchema,
  type QuizResult,
} from "@/lib/ai/schemas";
import { getDataProvider } from "@/lib/data-provider";
import { mockCannedAnalysis, mockCannedFlashcards, mockCannedLesson, mockCannedQuiz } from "@/lib/mock/data";
import { isD1EnvPresent } from "@/lib/cloudflare/config";

export type AnalyzeActionError = "noText" | "aiFailed" | "unknown";

export type AnalyzeActionResult = { ok: true } | { ok: false; error: AnalyzeActionError };

export type GenerateLessonActionError =
  | "noAnalysis"
  | "needsOverwriteConfirm"
  | "aiFailed"
  | "unknown";

export type GenerateLessonActionResult =
  | { ok: true; lessonId: string }
  | { ok: false; error: GenerateLessonActionError };

export type GenerateFlashcardsActionError = "noAnalysis" | "aiFailed" | "unknown";

export type GenerateQuizActionError =
  | "noAnalysis"
  | "needsOverwriteConfirm"
  | "aiFailed"
  | "unknown";

export type GenerateQuizActionResult =
  | { ok: true; quizId: string }
  | { ok: false; error: GenerateQuizActionError };

/** Error message cap for materials.error_message (keeps rows and chips readable). */
const MAX_ERROR_MESSAGE = 300;

type QuizQuestionWithId = QuizResult["questions"][number] & { id: string };

function withQuestionIds(questions: QuizResult["questions"]): QuizQuestionWithId[] {
  return questions.map((question): QuizQuestionWithId => {
    const id = randomUUID();
    if (question.type === "mcq") return { ...question, id };
    if (question.type === "true_false") return { ...question, id };
    return { ...question, id };
  });
}

/**
 * Runs the AI analysis for one material: normalize input -> truncate to the
 * 24k sampled budget -> gateway -> provider write -> flip the status. Blocking
 * on purpose (no streaming); the client shows a pending state on the button.
 * In mock mode the provider gets a canned analysis after a short delay.
 */
export async function analyzeMaterialAction(materialId: string): Promise<AnalyzeActionResult> {
  const id = String(materialId ?? "").trim();
  if (!id) return { ok: false, error: "unknown" };

  const provider = getDataProvider();
  const input = await provider.getMaterialAnalysisInput(id).catch(() => null);
  if (!input) return { ok: false, error: "unknown" };

  const refresh = () => {
    revalidatePath("/materials");
    revalidatePath(`/courses/${input.courseId}`);
  };

  if (!isD1EnvPresent()) {
    // Mock mode: canned content after a short delay so the flow stays walkable.
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await provider.upsertAnalysis(id, mockCannedAnalysis(input.name));
    await provider.updateMaterialStatus(id, "analyzed");
    refresh();
    return { ok: true };
  }

  if (!input.rawText || !input.rawText.trim()) return { ok: false, error: "noText" };

  try {
    await provider.updateMaterialStatus(id, "processing");
    refresh();

    const { system, user } = buildAnalysisMessages(prepareAnalysisInput(input.rawText));
    const analysis = await chatJSON({ system, user, schema: analysisSchema });
    await provider.upsertAnalysis(id, analysis);
    await provider.updateMaterialStatus(id, "analyzed");
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).slice(
      0,
      MAX_ERROR_MESSAGE,
    );
    console.error(`[analyzeMaterialAction] analysis failed for material ${id}: ${message}`);
    await provider.updateMaterialStatus(id, "error", "aiFailed").catch((statusError: unknown) => {
      // If even the error-status write fails, the row would stay "processing"
      // forever; surface that to the server log instead of swallowing it.
      console.error(`[analyzeMaterialAction] could not record the error state of material ${id}:`, statusError);
    });
    refresh();
    return { ok: false, error: "aiFailed" };
  }

  refresh();
  return { ok: true };
}

/**
 * Opens or creates the material's canonical lesson. An explicit lesson ID
 * regenerates that lesson from the material's analysis instead. Regeneration
 * of a lesson with edits is refused unless the
 * caller passes overwriteEdited, which the client sets only after the
 * explicit confirm-then-overwrite dialog. Blocking; mock mode returns canned
 * content after a short delay.
 */
export async function generateLessonAction(
  materialId: string,
  options?: { regenerateLessonId: string; overwriteEdited?: boolean },
): Promise<GenerateLessonActionResult> {
  const id = String(materialId ?? "").trim();
  if (!id) return { ok: false, error: "unknown" };

  const provider = getDataProvider();
  const input = await provider.getMaterialAnalysisInput(id).catch(() => null);
  if (!input) return { ok: false, error: "unknown" };

  const refresh = (lessonId: string) => {
    revalidatePath("/materials");
    revalidatePath("/lessons");
    revalidatePath(`/lessons/${lessonId}`);
    revalidatePath(`/courses/${input.courseId}`);
  };

  const existing = options
    ? await provider.getLesson(options.regenerateLessonId).catch(() => null)
    : await provider.getLessonForMaterial(id).catch(() => null);
  if (!options && existing) {
    refresh(existing.id);
    return { ok: true, lessonId: existing.id };
  }
  if (options && existing?.materialId !== id) {
    return { ok: false, error: "unknown" };
  }
  if (existing && existing.source !== "ai" && options?.overwriteEdited !== true) {
    return { ok: false, error: "needsOverwriteConfirm" };
  }

  const analyses = await provider.getMaterialAnalyses(input.courseId).catch(() => []);
  const analysis = analyses.find((item) => item.materialId === id);
  if (!analysis) return { ok: false, error: "noAnalysis" };

  let lesson;
  try {
    if (isD1EnvPresent()) {
      const { system, user } = buildLessonMessages(analysis);
      lesson = await chatJSON({ system, user, schema: lessonSchema });
    } else {
      // Mock mode: canned content after a short delay so the flow stays walkable.
      await new Promise((resolve) => setTimeout(resolve, 1200));
      lesson = mockCannedLesson(input.name);
    }
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).slice(
      0,
      MAX_ERROR_MESSAGE,
    );
    console.error(`[generateLessonAction] AI call failed for material ${id}: ${message}`);
    return { ok: false, error: "aiFailed" };
  }

  let lessonId: string;
  try {
    if (existing) {
      const onlyUnedited = options?.overwriteEdited !== true;
      if (!await provider.updateLesson(existing.id, lesson, "ai", onlyUnedited)) {
        return { ok: false, error: onlyUnedited ? "needsOverwriteConfirm" : "unknown" };
      }
      lessonId = existing.id;
    } else {
      lessonId = (await provider.createLesson(id, lesson)).id;
    }
  } catch (error) {
    console.error(`[generateLessonAction] lesson write failed for material ${id}:`, error);
    return { ok: false, error: "unknown" };
  }

  refresh(lessonId);
  return { ok: true, lessonId };
}

/**
 * Generates (or regenerates) the flashcard deck of one lesson from the
 * analysis plus the lesson outline. Regeneration replaces only unedited "ai"
 * cards; "ai_edited" and "manual" cards are kept (plan rule), so no overwrite
 * flag is needed. The old deck is only touched after the AI reply passes its
 * schema, so a failure leaves the existing cards untouched.
 */
export async function generateFlashcardsAction(
  lessonId: string,
  options?: { generateInVietnamese?: boolean },
): Promise<
  { ok: true } | { ok: false; error: GenerateFlashcardsActionError }
> {
  const id = String(lessonId ?? "").trim();
  if (!id) return { ok: false, error: "unknown" };

  const provider = getDataProvider();
  const lesson = await provider.getLesson(id).catch(() => null);
  if (!lesson) return { ok: false, error: "unknown" };

  const analyses = await provider.getMaterialAnalyses(lesson.courseId).catch(() => []);
  const analysis = analyses.find((item) => item.materialId === lesson.materialId);
  if (!analysis) return { ok: false, error: "noAnalysis" };

  let cards;
  try {
    if (isD1EnvPresent()) {
      const { system, user } = buildFlashcardsMessages(analysis, {
        title: lesson.title,
        summary: lesson.summary,
        sections: lesson.sections.map((section) => ({
          heading: section.heading,
          keyPoints: section.keyPoints,
        })),
      }, { generateInVietnamese: options?.generateInVietnamese === true });
      cards = await chatJSON({ system, user, schema: flashcardsSchema });
    } else {
      // Mock mode: canned content after a short delay so the flow stays walkable.
      await new Promise((resolve) => setTimeout(resolve, 1200));
      cards = mockCannedFlashcards(lesson.title);
    }
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).slice(
      0,
      MAX_ERROR_MESSAGE,
    );
    console.error(`[generateFlashcardsAction] AI call failed for lesson ${id}: ${message}`);
    return { ok: false, error: "aiFailed" };
  }

  const existing = await provider.getLessonFlashcards(id).catch(() => []);
  if (existing.length > 0) await provider.deleteAiFlashcardsByLesson(id);
  await provider.createFlashcards(id, cards.cards);

  revalidatePath("/review/flashcards");
  revalidatePath(`/lessons/${id}`);
  revalidatePath(`/courses/${lesson.courseId}`);
  revalidatePath("/");
  return { ok: true };
}

/**
 * Generates (or regenerates) the single quiz of one lesson from the analysis
 * plus the lesson outline. Same overwrite rule as lessons: an already-edited
 * quiz (source "ai_edited") regenerates only with the explicit
 * overwriteEdited flag; regeneration assigns fresh question ids and flips the
 * source back to "ai". A failure keeps the old quiz untouched.
 */
export async function generateQuizAction(
  lessonId: string,
  options?: { overwriteEdited?: boolean; generateInVietnamese?: boolean },
): Promise<GenerateQuizActionResult> {
  const id = String(lessonId ?? "").trim();
  if (!id) return { ok: false, error: "unknown" };

  const provider = getDataProvider();
  const lesson = await provider.getLesson(id).catch(() => null);
  if (!lesson) return { ok: false, error: "unknown" };

  const analyses = await provider.getMaterialAnalyses(lesson.courseId).catch(() => []);
  const analysis = analyses.find((item) => item.materialId === lesson.materialId);
  if (!analysis) return { ok: false, error: "noAnalysis" };

  const existing = await provider.getQuizForLesson(id).catch(() => null);
  if (existing?.source === "ai_edited" && !options?.overwriteEdited) {
    return { ok: false, error: "needsOverwriteConfirm" };
  }

  let quiz;
  try {
    if (isD1EnvPresent()) {
      const { system, user } = buildQuizMessages(analysis, {
        title: lesson.title,
        summary: lesson.summary,
        sections: lesson.sections.map((section) => ({
          heading: section.heading,
          keyPoints: section.keyPoints,
        })),
      }, { generateInVietnamese: options?.generateInVietnamese === true });
      quiz = await chatJSON({ system, user, schema: quizSchema });
    } else {
      // Mock mode: canned content after a short delay so the flow stays walkable.
      await new Promise((resolve) => setTimeout(resolve, 1200));
      quiz = mockCannedQuiz(lesson.title);
    }
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).slice(
      0,
      MAX_ERROR_MESSAGE,
    );
    console.error(`[generateQuizAction] AI call failed for lesson ${id}: ${message}`);
    return { ok: false, error: "aiFailed" };
  }

  let quizId: string;
  if (existing) {
    const saved = await provider.updateQuiz(
      existing.id,
      withQuestionIds(quiz.questions),
      "ai",
      existing.version,
      options?.generateInVietnamese === true ? quiz.title : undefined,
    );
    if (!saved) return { ok: false, error: "unknown" };
    quizId = existing.id;
  } else {
    quizId = (await provider.createQuiz(id, quiz)).id;
  }

  revalidatePath(`/lessons/${id}`);
  revalidatePath(`/quiz/${quizId}`);
  revalidatePath(`/courses/${lesson.courseId}`);
  return { ok: true, quizId };
}
