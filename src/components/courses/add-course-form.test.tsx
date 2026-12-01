// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createCourseAction, refresh } = vi.hoisted(() => ({
  createCourseAction: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

vi.mock("@/lib/actions/courses", () => ({
  createCourseAction,
}));

import AddCourseForm from "./add-course-form";

describe("AddCourseForm submit button", () => {
  beforeEach(() => {
    createCourseAction.mockReset().mockResolvedValue({ ok: true });
    refresh.mockClear();
  });
  afterEach(cleanup);

  const submitButton = () =>
    screen.getByRole("button", { name: "createCourse" }) as HTMLButtonElement;

  it("is disabled while the name is empty", () => {
    render(<AddCourseForm />);
    expect(submitButton().disabled).toBe(true);
  });

  it("submits a blank date and refreshes after a successful save", async () => {
    render(<AddCourseForm />);
    fireEvent.change(screen.getByPlaceholderText("fieldNamePlaceholder"), { target: { value: "New course" } });
    fireEvent.click(submitButton());

    await screen.findByText("courseCreated");
    expect(createCourseAction).toHaveBeenCalledWith({ name: "New course", goal: "", color: "primary", examDate: "" });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("keeps the entered data when the action rejects it", async () => {
    createCourseAction.mockResolvedValue({ ok: false });
    render(<AddCourseForm />);
    const nameInput = screen.getByPlaceholderText("fieldNamePlaceholder");
    fireEvent.change(nameInput, { target: { value: "New course" } });
    fireEvent.click(submitButton());

    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("courseCreateFailed"));
    expect((nameInput as HTMLInputElement).value).toBe("New course");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("enables once the name is filled and disables again for whitespace-only", () => {
    render(<AddCourseForm />);
    const nameInput = screen.getByPlaceholderText("fieldNamePlaceholder");
    fireEvent.change(nameInput, { target: { value: "Triết học Mác" } });
    expect(submitButton().disabled).toBe(false);
    fireEvent.change(nameInput, { target: { value: "   " } });
    expect(submitButton().disabled).toBe(true);
  });
});
