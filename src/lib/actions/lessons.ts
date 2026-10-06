"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { lessonSectionSchema } from "@/lib/ai/schemas";
import { getDataProvider } from "@/lib/data-provider";

export type UpdateLessonSectionsActionError = "invalidSections" | "unknown";

export type UpdateLessonSectionsActionResult =
  | { ok: true }
  | { ok: false; error: UpdateLessonSectionsActionError };

const sectionsSchema = z.array(lessonSectionSchema).min(1);

/**
 * Saves the user's section edits: rewrites the lesson's own columns and flips
 * the row-level source to "ai_edited" (plan regeneration rule). The title,
 * summary and estimated time pass through unchanged.
 */
export async function updateLessonSectionsAction(
  lessonId: string,
  sections: { heading: string; paragraphs: string[]; keyPoints: string[] }[],
): Promise<UpdateLessonSectionsActionResult> {
  const id = String(lessonId ?? "").trim();
  if (!id) return { ok: false, error: "unknown" };

  const parsed = sectionsSchema.safeParse(sections);
  if (!parsed.success) return { ok: false, error: "invalidSections" };

  const provider = getDataProvider();
  let courseId: string;
  try {
    const lesson = await provider.getLesson(id);
    courseId = lesson.courseId;
    await provider.updateLesson(
      id,
      {
        title: lesson.title,
        summary: lesson.summary,
        estimatedMinutes: lesson.estimatedMinutes,
        sections: parsed.data,
      },
      "ai_edited",
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[updateLessonSectionsAction] lesson read/write failed: ${message}`);
    return { ok: false, error: "unknown" };
  }

  revalidatePath(`/lessons/${id}`);
  revalidatePath("/lessons");
  revalidatePath(`/courses/${courseId}`);
  return { ok: true };
}
