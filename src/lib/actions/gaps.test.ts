import { beforeEach, describe, expect, it, vi } from "vitest";

import { setGapStatusAction } from "./gaps";

const { setGapStatus } = vi.hoisted(() => ({
  setGapStatus: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/lib/data-provider", () => ({
  getDataProvider: () => ({ setGapStatus }),
}));

describe("setGapStatusAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setGapStatus.mockResolvedValue(undefined);
  });

  it("forwards the gap id and status to the provider", async () => {
    const result = await setGapStatusAction("gap-1", "mastered");

    expect(result).toEqual({ ok: true });
    expect(setGapStatus).toHaveBeenCalledWith("gap-1", "mastered");
  });

  it("rejects an unknown status without writing", async () => {
    const result = await setGapStatusAction("gap-1", "closed");

    expect(result).toEqual({ ok: false });
    expect(setGapStatus).not.toHaveBeenCalled();
  });

  it("rejects a blank gap id without writing", async () => {
    const result = await setGapStatusAction("  ", "mastered");

    expect(result).toEqual({ ok: false });
    expect(setGapStatus).not.toHaveBeenCalled();
  });
});
