import { afterAll, describe, expect, it } from "vitest";

import { mockDataProvider } from "./data";

const minutes = { priority: 4, difficulty: 3, estimatedMinutes: 90 };

describe("mock task management", () => {
  const created: string[] = [];

  afterAll(async () => {
    for (const id of created) await mockDataProvider.deleteTask(id);
  });

  async function track(title: string) {
    expect(
      await mockDataProvider.saveTask({ title, deadline: "2026-12-10", ...minutes }),
    ).toBe(true);
    const task = (await mockDataProvider.getTasks()).find((t) => t.title === title)!;
    expect(task).toBeTruthy();
    created.push(task.id);
    return task;
  }

  it("creates a task with a course, defaulting to todo", async () => {
    expect(
      await mockDataProvider.saveTask({
        title: "Việc gắn môn", deadline: "2026-12-10", ...minutes, courseId: "course-calc2",
      }),
    ).toBe(true);
    const task = (await mockDataProvider.getTasks()).find((t) => t.title === "Việc gắn môn")!;
    created.push(task.id);
    expect(task).toMatchObject({ courseId: "course-calc2", status: "todo", ...minutes });
    expect(await mockDataProvider.saveTask({
      title: "Việc gắn môn lạ", deadline: "2026-12-10", ...minutes, courseId: "course-x",
    })).toBe(false);
    expect((await mockDataProvider.getTasks()).some((t) => t.title === "Việc gắn môn lạ")).toBe(false);
  });

  it("edits fields while keeping the id and current status, and can clear the course", async () => {
    const task = await track("Việc cần sửa");
    await mockDataProvider.setTaskStatus(task.id, "in_progress");
    expect(await mockDataProvider.saveTask({
      id: task.id, title: "Việc đã sửa", deadline: "2026-12-11",
      priority: 5, difficulty: 2, estimatedMinutes: 30, courseId: "course-dsa",
    })).toBe(true);
    expect((await mockDataProvider.getTasks()).find((t) => t.id === task.id)).toMatchObject({
      id: task.id, status: "in_progress", title: "Việc đã sửa", courseId: "course-dsa",
      priority: 5, difficulty: 2, estimatedMinutes: 30,
    });
    expect(await mockDataProvider.saveTask({
      id: task.id, title: "Việc bỏ môn", deadline: "2026-12-12", priority: 2, difficulty: 2, estimatedMinutes: 20,
    })).toBe(true);
    const cleared = (await mockDataProvider.getTasks()).find((t) => t.id === task.id)!;
    expect(cleared.courseId).toBeUndefined();
    expect(cleared.status).toBe("in_progress");
  });

  it("rejects foreign ids and deletes only own tasks", async () => {
    const task = await track("Việc cần xóa");
    expect(await mockDataProvider.saveTask({
      id: "no-such-task", title: "Không có", deadline: "2026-12-10", ...minutes,
    })).toBe(false);
    expect(await mockDataProvider.deleteTask(task.id)).toBe(true);
    expect((await mockDataProvider.getTasks()).some((t) => t.id === task.id)).toBe(false);
    expect(await mockDataProvider.deleteTask(task.id)).toBe(false);
  });
});
