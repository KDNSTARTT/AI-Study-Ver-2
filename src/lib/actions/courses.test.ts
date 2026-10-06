import { describe, expect, it, vi } from "vitest";

import { createCourseAction } from "./courses";

const { createCourse } = vi.hoisted(() => ({
  createCourse: vi.fn(async () => ({ id: "c-new" })),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/lib/data-provider", () => ({
  getDataProvider: () => ({ createCourse }),
}));

describe("createCourseAction", () => {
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
      }),
    );
  });
});
