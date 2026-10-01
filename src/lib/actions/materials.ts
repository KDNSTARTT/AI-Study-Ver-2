"use server";

import { revalidatePath } from "next/cache";

import { getDataProvider } from "@/lib/data-provider";
import type { MaterialType } from "@/lib/types";

const TYPES: MaterialType[] = ["pdf", "docx", "txt", "paste"];

export async function createMaterialAction(input: {
  courseId: string;
  name: string;
  type: string;
  sizeBytes?: number;
  wordCount?: number;
}): Promise<{ ok: boolean }> {
  const courseId = input.courseId.trim();
  const name = input.name.trim().slice(0, 120);
  if (!courseId || !name || !TYPES.includes(input.type as MaterialType)) {
    return { ok: false };
  }

  await getDataProvider().createMaterial({
    courseId,
    name,
    type: input.type as MaterialType,
    sizeBytes: input.sizeBytes,
    wordCount: input.wordCount,
  });
  revalidatePath("/materials");
  revalidatePath(`/courses/${courseId}`);
  return { ok: true };
}
