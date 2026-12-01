import { beforeEach, describe, expect, it, vi } from "vitest";
import { revalidatePath } from "next/cache";

import { createCourseAction } from "./courses";

const { createCourse } = vi.hoisted(() => ({
  createCourse: vi.fn(async () => ({ id: "c-new" })),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/lib/data-provider", () => ({
  getDataProvider: () => ({ createCourse }),
}));

describe("createCourseAction", () => {
  const input = { name: "New course", goal: "", color: "primary" };

  beforeEach(() => vi.clearAllMocks());

  it.each([undefined, ""])("saves a course without a schedule (%s)", async (examDate) => {
    await expect(createCourseAction({ ...input, examDate })).resolves.toEqual({ ok: true });
    expect(createCourse).toHaveBeenCalledWith({ ...input, examDate: undefined });
    expect(revalidatePath).toHaveBeenCalledWith("/");
    expect(revalidatePath).toHaveBeenCalledWith("/courses");
  });

  it.each(["not a date", "2026-02-30"])("rejects an invalid date (%s)", async (examDate) => {
    await expect(createCourseAction({ ...input, examDate })).resolves.toEqual({ ok: false });
    expect(createCourse).not.toHaveBeenCalled();
  });

  it("rejects whitespace-only names", async () => {
    await expect(createCourseAction({ ...input, name: "  " })).resolves.toEqual({ ok: false });
    expect(createCourse).not.toHaveBeenCalled();
  });

  it("slices oversized name and goal to the action caps", async () => {
    await createCourseAction({
      name: "n".repeat(500),
      goal: "g".repeat(5_000),
      color: "primary",
      examDate: "2026-12-01",
    });

    expect(createCourse).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "n".repeat(120),
        goal: "g".repeat(2_000),
        examDate: "2026-12-01T17:00:00.000Z",
        examDay: "2026-12-01",
      }),
    );
  });
});
