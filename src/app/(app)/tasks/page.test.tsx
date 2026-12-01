// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

import TasksPage from "./page";
import type { Course, Task } from "@/lib/types";
import viMessages from "../../../../messages/vi.json";

const { getTasks, getCourses, saveTaskAction, deleteTaskAction, setTaskStatusAction, refresh } = vi.hoisted(() => ({
  getTasks: vi.fn(),
  getCourses: vi.fn(),
  saveTaskAction: vi.fn(),
  deleteTaskAction: vi.fn(),
  setTaskStatusAction: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("@/lib/session-profile", () => ({
  getSessionProvider: () => ({ getTasks, getCourses }),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: "tasks") =>
    createTranslator({ locale: "vi", messages: viMessages, namespace }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/actions/tasks", () => ({ saveTaskAction, deleteTaskAction, setTaskStatusAction }));

Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
  configurable: true,
  value(this: HTMLDialogElement) {
    this.open = true;
  },
});
Object.defineProperty(HTMLDialogElement.prototype, "close", {
  configurable: true,
  value(this: HTMLDialogElement) {
    this.open = false;
  },
});

const course: Course = {
  id: "course-calc2",
  name: "Giải tích 2",
  color: "primary",
  goal: "",
  milestones: [],
  description: "",
};

const inProgress: Task = {
  id: "task-1",
  courseId: "course-calc2",
  title: "Làm bài chuỗi số",
  deadline: "2026-12-10T00:00:00.000Z",
  priority: 4,
  difficulty: 3,
  estimatedMinutes: 90,
  status: "in_progress",
};

const todo: Task = {
  id: "task-2",
  title: "Đọc chương 5",
  deadline: "2026-12-05T00:00:00.000Z",
  priority: 2,
  difficulty: 2,
  estimatedMinutes: 30,
  status: "todo",
};

function localized(page: React.ReactElement) {
  return (
    <NextIntlClientProvider locale="vi" messages={viMessages} timeZone="Asia/Ho_Chi_Minh">
      {page}
    </NextIntlClientProvider>
  );
}

async function openPage(tasks: Task[]) {
  getTasks.mockResolvedValue(tasks);
  const view = render(localized(await TasksPage()));
  return view;
}

describe("TasksPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCourses.mockResolvedValue([course]);
    saveTaskAction.mockResolvedValue({ ok: true }) as Mock;
    deleteTaskAction.mockResolvedValue({ ok: true }) as Mock;
    setTaskStatusAction.mockResolvedValue({ ok: true }) as Mock;
  });

  afterEach(() => {
    cleanup();
  });

  it("renders tasks sorted by status with course names and an add button", async () => {
    const { container } = await openPage([todo, inProgress]);

    expect(screen.getByText("Làm bài chuỗi số")).toBeTruthy();
    expect(screen.getByText("Giải tích 2")).toBeTruthy();
    expect(screen.queryByText("Đọc chương 5")).toBeTruthy();
    // in_progress sorts before todo regardless of deadline
    expect(container.textContent!.indexOf("Làm bài chuỗi số")).toBeLessThan(
      container.textContent!.indexOf("Đọc chương 5"),
    );
    expect(screen.getAllByRole("button", { name: "Thêm nhiệm vụ" })).toHaveLength(1);
  });

  it("creates a task from the empty state without an id", async () => {
    await openPage([]);

    const addButtons = screen.getAllByRole("button", { name: "Thêm nhiệm vụ" });
    expect(addButtons).toHaveLength(2); // toolbar + empty state
    fireEvent.click(addButtons[addButtons.length - 1]);

    fireEvent.change(screen.getByLabelText("Tên nhiệm vụ"), { target: { value: "Chuẩn bị đồ án" } });
    fireEvent.change(screen.getByLabelText("Hạn chót"), { target: { value: "2026-12-15" } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu nhiệm vụ" }));

    await waitFor(() => {
      expect(saveTaskAction).toHaveBeenCalledWith({
        id: undefined,
        title: "Chuẩn bị đồ án",
        deadline: "2026-12-15",
        courseId: undefined,
        priority: 3,
        difficulty: 3,
        estimatedMinutes: 30,
      });
    });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(screen.queryByLabelText("Tên nhiệm vụ")).toBeNull();
  });

  it("edits a task keeping its id and current status", async () => {
    await openPage([inProgress, todo]);

    fireEvent.click(screen.getAllByRole("button", { name: "Chỉnh sửa nhiệm vụ" })[0]);
    expect((screen.getByLabelText("Tên nhiệm vụ") as HTMLInputElement).value).toBe("Làm bài chuỗi số");
    expect((screen.getByLabelText("Hạn chót") as HTMLInputElement).value).toBe("2026-12-10");
    expect((screen.getByLabelText("Ưu tiên") as HTMLSelectElement).value).toBe("4");
    expect((screen.getByLabelText("Môn học") as HTMLSelectElement).value).toBe("course-calc2");

    fireEvent.change(screen.getByLabelText("Tên nhiệm vụ"), { target: { value: "Làm bài chuỗi số, phần 2" } });
    fireEvent.change(screen.getByLabelText("Hạn chót"), { target: { value: "2026-12-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu nhiệm vụ" }));

    await waitFor(() => {
      expect(saveTaskAction).toHaveBeenCalledWith({
        id: "task-1",
        title: "Làm bài chuỗi số, phần 2",
        deadline: "2026-12-01",
        courseId: "course-calc2",
        priority: 4,
        difficulty: 3,
        estimatedMinutes: 90,
      });
    });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("shows the task title before deletion, with cancel and confirm", async () => {
    await openPage([inProgress]);

    fireEvent.click(screen.getByRole("button", { name: "Xóa nhiệm vụ" }));
    expect(screen.getByText("Bạn muốn xóa nhiệm vụ “Làm bài chuỗi số”?")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Hủy" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Hủy" }));
    expect(deleteTaskAction).not.toHaveBeenCalled();
    expect(screen.queryByText("Bạn muốn xóa nhiệm vụ “Làm bài chuỗi số”?")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Xóa nhiệm vụ" }));
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận xóa" }));
    await waitFor(() => expect(deleteTaskAction).toHaveBeenCalledWith("task-1"));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("shows a save error when the action refuses", async () => {
    saveTaskAction.mockResolvedValue({ ok: false }) as Mock;
    await openPage([]);

    fireEvent.click(screen.getAllByRole("button", { name: "Thêm nhiệm vụ" })[0]);
    fireEvent.change(screen.getByLabelText("Tên nhiệm vụ"), { target: { value: "Việc không hợp lệ" } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu nhiệm vụ" }));

    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.queryByLabelText("Tên nhiệm vụ")).toBeTruthy(); // dialog stays open
  });
});
