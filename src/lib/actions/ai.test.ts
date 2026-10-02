import { beforeEach, describe, expect, it, vi } from "vitest";

import { analyzeMaterialAction } from "./ai";

const { chatJSON, getMaterialAnalysisInput, updateMaterialStatus, upsertAnalysis } = vi.hoisted(() => ({
  chatJSON: vi.fn(),
  getMaterialAnalysisInput: vi.fn(),
  updateMaterialStatus: vi.fn(),
  upsertAnalysis: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/lib/data-provider", () => ({
  getDataProvider: () => ({ getMaterialAnalysisInput, updateMaterialStatus, upsertAnalysis }),
}));

vi.mock("@/lib/supabase/config", () => ({ isSupabaseConfigured: () => true }));

// prompts.ts (unmocked) imports sampleText from the real chat module, so keep
// the actual exports and override only chatJSON.
vi.mock("@/lib/ai/chat", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai/chat")>()),
  chatJSON,
}));

const INPUT = { courseId: "c1", name: "Tai lieu", rawText: "Noi dung tai lieu" };

describe("analyzeMaterialAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getMaterialAnalysisInput.mockResolvedValue(INPUT);
    updateMaterialStatus.mockResolvedValue(undefined);
    upsertAnalysis.mockResolvedValue(undefined);
  });

  it("records the error status and returns aiFailed when the AI call fails", async () => {
    chatJSON.mockRejectedValue(new Error("AI provider returned 500: boom"));

    const result = await analyzeMaterialAction("m1");

    expect(result).toEqual({ ok: false, error: "aiFailed" });
    expect(updateMaterialStatus).toHaveBeenNthCalledWith(1, "m1", "processing");
    expect(updateMaterialStatus).toHaveBeenNthCalledWith(2, "m1", "error", "AI provider returned 500: boom");
  });

  it("does not crash and logs when the error-status write itself fails", async () => {
    chatJSON.mockRejectedValue(new Error("AI provider returned 500: boom"));
    // the second call (status "error") is the one that fails
    updateMaterialStatus.mockImplementation((_id: string, status: string) =>
      status === "error" ? Promise.reject(new Error("RLS write failed")) : Promise.resolve(),
    );
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const result = await analyzeMaterialAction("m1");

    expect(result).toEqual({ ok: false, error: "aiFailed" });
    expect(logged).toHaveBeenCalledTimes(1);
    expect(String(logged.mock.calls[0][0])).toContain("analyzeMaterialAction");
    logged.mockRestore();
  });

  it("returns noText without touching statuses when the material has no raw text", async () => {
    getMaterialAnalysisInput.mockResolvedValue({ ...INPUT, rawText: "   " });

    const result = await analyzeMaterialAction("m1");

    expect(result).toEqual({ ok: false, error: "noText" });
    expect(updateMaterialStatus).not.toHaveBeenCalled();
    expect(chatJSON).not.toHaveBeenCalled();
  });
});
