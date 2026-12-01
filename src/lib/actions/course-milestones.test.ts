import { beforeEach, describe, expect, it, vi } from "vitest";
import { revalidatePath } from "next/cache";
import { deleteCourseMilestoneAction, saveCourseMilestoneAction } from "./course-milestones";

const provider = vi.hoisted(() => ({
  createCourseMilestone: vi.fn(),
  updateCourseMilestone: vi.fn(),
  deleteCourseMilestone: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/data-provider", () => ({ getDataProvider: () => provider }));

describe("course milestone actions", () => {
  beforeEach(() => vi.resetAllMocks());

  it.each([
    { name: "  ", dueAt: "2026-12-04T01:00:00Z" },
    { name: "x".repeat(121), dueAt: "2026-12-04T01:00:00Z" },
    { name: "Valid", dueAt: "2026-02-30T01:00:00Z" },
    { name: "Valid", dueAt: "2026-12-04" },
    { name: "Valid", dueAt: "2026-12-04T01:00" },
  ])("rejects malformed fields at the server", async (input) => {
    expect(await saveCourseMilestoneAction("course", undefined, input)).toEqual({ ok: false });
    expect(provider.createCourseMilestone).not.toHaveBeenCalled();
  });

  it("trims names, normalizes the UTC instant and refreshes the three affected screens", async () => {
    provider.createCourseMilestone.mockResolvedValue({ id: "new" });
    expect(await saveCourseMilestoneAction("course", undefined, {
      name: "  Checkpoint  ", dueAt: "2026-12-04T01:00:00Z",
    })).toEqual({ ok: true });
    expect(provider.createCourseMilestone).toHaveBeenCalledWith("course", {
      name: "Checkpoint", dueAt: "2026-12-04T01:00:00.000Z",
    });
    expect(vi.mocked(revalidatePath).mock.calls).toEqual([["/courses/course"], ["/courses"], ["/"]]);
  });

  it("keeps missing or inaccessible milestones unsuccessful without invalidating caches", async () => {
    provider.updateCourseMilestone.mockResolvedValue(null);
    provider.deleteCourseMilestone.mockResolvedValue(false);
    expect(await saveCourseMilestoneAction("course", "unknown", {
      name: "Checkpoint", dueAt: "2026-12-04T01:00:00Z",
    })).toEqual({ ok: false });
    expect(await deleteCourseMilestoneAction("course", "unknown")).toEqual({ ok: false });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
