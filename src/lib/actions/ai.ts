"use server";

import { revalidatePath } from "next/cache";

import { chatJSON } from "@/lib/ai/chat";
import { buildAnalysisMessages, prepareAnalysisInput } from "@/lib/ai/prompts";
import { analysisSchema } from "@/lib/ai/schemas";
import { getDataProvider } from "@/lib/data-provider";
import { mockCannedAnalysis } from "@/lib/mock/data";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export type AnalyzeActionError = "noText" | "aiFailed" | "unknown";

export type AnalyzeActionResult = { ok: true } | { ok: false; error: AnalyzeActionError };

/** Error message cap for materials.error_message (keeps rows and chips readable). */
const MAX_ERROR_MESSAGE = 300;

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

  if (!isSupabaseConfigured()) {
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
    await provider.updateMaterialStatus(id, "error", message).catch((statusError: unknown) => {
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
