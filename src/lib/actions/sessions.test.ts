import { beforeEach, describe, expect, it, vi } from "vitest";

import { recordStudySessionAction } from "./sessions";

const { recordStudySession } = vi.hoisted(() => ({
  recordStudySession: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/lib/data-provider", () => ({
  getDataProvider: () => ({ recordStudySession }),
}));

describe("recordStudySessionAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recordStudySession.mockResolvedValue(undefined);
  });

  it("forwards a valid kind, elapsed duration and course", async () => {
    const result = await recordStudySessionAction("review", 90_000, " c1 ");

    expect(result).toEqual({ ok: true });
    expect(recordStudySession).toHaveBeenCalledWith({
      kind: "review",
      elapsedMs: 90_000,
      courseId: "c1",
    });
  });

  it("rejects an unknown kind without writing", async () => {
    const result = await recordStudySessionAction("gambling", 90_000);

    expect(result).toEqual({ ok: false });
    expect(recordStudySession).not.toHaveBeenCalled();
  });

  it("rejects a non-positive or non-numeric duration without writing", async () => {
    expect(await recordStudySessionAction("review", 0)).toEqual({ ok: false });
    expect(await recordStudySessionAction("review", -1)).toEqual({ ok: false });
    expect(await recordStudySessionAction("review", Number.NaN)).toEqual({ ok: false });
    expect(recordStudySession).not.toHaveBeenCalled();
  });

  it("reports failure when the provider write throws", async () => {
    recordStudySession.mockRejectedValue(new Error("boom"));

    const result = await recordStudySessionAction("review", 90_000);

    expect(result).toEqual({ ok: false });
  });
});
