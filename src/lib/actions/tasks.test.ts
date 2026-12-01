import { beforeEach, describe, expect, it, vi } from "vitest";

import { deleteTaskAction, saveTaskAction } from "./tasks";

const { saveTask, deleteTask } = vi.hoisted(() => ({
  saveTask: vi.fn(async () => true),
  deleteTask: vi.fn(async () => true),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/lib/data-provider", () => ({
  getDataProvider: () => ({ saveTask, deleteTask }),
}));

const valid = {
  title: "Bài tập tuần 5",
  deadline: "2026-12-10",
  priority: 3,
  difficulty: 2,
  estimatedMinutes: 45,
};

describe("saveTaskAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("passes a valid payload to the provider", async () => {
    expect(await saveTaskAction(valid)).toEqual({ ok: true });
    expect(saveTask).toHaveBeenCalledWith(valid);
  });

  it("keeps the id and optional course when editing", async () => {
    await saveTaskAction({ ...valid, id: "task-1", courseId: "course-1" });
    expect(saveTask).toHaveBeenCalledWith({ ...valid, id: "task-1", courseId: "course-1" });
  });

  it.each([
    ["an empty title", { ...valid, title: "   " }],
    ["a non-ISO deadline", { ...valid, deadline: "12/10/2026" }],
    ["priority 0", { ...valid, priority: 0 }],
    ["priority 6", { ...valid, priority: 6 }],
    ["difficulty 0", { ...valid, difficulty: 0 }],
    ["difficulty 6", { ...valid, difficulty: 6 }],
    ["fractional minutes", { ...valid, estimatedMinutes: 1.5 }],
    ["zero minutes", { ...valid, estimatedMinutes: 0 }],
    ["a missing title", { ...valid, title: undefined }],
  ])("rejects %s", async (_label, input) => {
    expect(await saveTaskAction(input)).toEqual({ ok: false });
    expect(saveTask).not.toHaveBeenCalled();
  });

  it("reports a provider refusal (foreign course or task)", async () => {
    saveTask.mockResolvedValueOnce(false);
    expect(await saveTaskAction({ ...valid, courseId: "foreign-course" })).toEqual({ ok: false });
  });
});

describe("deleteTaskAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("deletes by id", async () => {
    expect(await deleteTaskAction("task-1")).toEqual({ ok: true });
    expect(deleteTask).toHaveBeenCalledWith("task-1");
  });

  it("rejects an empty id", async () => {
    expect(await deleteTaskAction("  ")).toEqual({ ok: false });
    expect(deleteTask).not.toHaveBeenCalled();
  });

  it("reports a refused delete", async () => {
    deleteTask.mockResolvedValueOnce(false);
    expect(await deleteTaskAction("foreign-task")).toEqual({ ok: false });
  });
});
