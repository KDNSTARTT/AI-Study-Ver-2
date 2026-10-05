"use server";

import { z } from "zod";

import { chatText } from "@/lib/ai/chat";
import { buildTutorMessages, type TutorContext } from "@/lib/ai/prompts";
import { getDataProvider } from "@/lib/data-provider";
import { mockCannedTutorReply } from "@/lib/mock/data";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export type TutorActionError = "invalid" | "aiFailed" | "unknown";

export type TutorActionResult = { ok: true; reply: string } | { ok: false; error: TutorActionError };

export interface TutorTurn {
  role: "user" | "assistant";
  content: string;
}

const tutorInputSchema = z.object({
  courseId: z.string().trim().min(1),
  message: z.string().trim().min(1).max(2_000),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().min(1).max(4_000),
      }),
    )
    .max(20)
    .default([]),
});

/**
 * One tutor turn: builds the bounded course context (analyses + lesson
 * outlines of the chosen course), sends the client-carried conversation
 * through the gateway in text mode, and returns the reply. Nothing is
 * persisted — the client owns the conversation.
 */
export async function sendTutorMessageAction(input: {
  courseId: string;
  message: string;
  history?: TutorTurn[];
}): Promise<TutorActionResult> {
  const parsed = tutorInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const { courseId, message, history } = parsed.data;

  if (!isSupabaseConfigured()) {
    // Mock mode: canned reply after a short delay so the chat stays walkable.
    await new Promise((resolve) => setTimeout(resolve, 600));
    return { ok: true, reply: mockCannedTutorReply() };
  }

  const provider = getDataProvider();
  let context: TutorContext;
  try {
    const [course, analyses, materials] = await Promise.all([
      provider.getCourse(courseId),
      provider.getMaterialAnalyses(courseId),
      provider.getMaterials(courseId),
    ]);
    const materialNames = new Map(materials.map((material) => [material.id, material.name]));
    context = {
      courseName: course.course.name,
      analyses: analyses.map((analysis) => ({
        materialName: materialNames.get(analysis.materialId) ?? analysis.materialId,
        summary: analysis.summary,
        topics: analysis.topics,
        keyConcepts: analysis.keyConcepts,
      })),
      lessons: course.lessons.map((lesson) => ({
        title: lesson.title,
        summary: lesson.summary,
        sections: lesson.sections.map((section) => ({
          heading: section.heading,
          keyPoints: section.keyPoints,
        })),
      })),
    };
  } catch {
    return { ok: false, error: "unknown" };
  }

  try {
    const { system, messages } = buildTutorMessages({ context, history, message });
    const reply = await chatText({ system, messages });
    return { ok: true, reply };
  } catch (error) {
    // Gateway failures (request/timeout) never block the UI silently: the
    // error is logged server-side and surfaced as aiFailed in the chat.
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`[sendTutorMessageAction] tutor turn failed: ${detail}`);
    return { ok: false, error: "aiFailed" };
  }
}
