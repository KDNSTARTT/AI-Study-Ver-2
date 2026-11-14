// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock("@/lib/actions/courses", () => ({
  createCourseAction: vi.fn(async () => ({ ok: true })),
}));

import AddCourseForm from "./add-course-form";

describe("AddCourseForm submit button", () => {
  afterEach(cleanup);

  const submitButton = () =>
    screen.getByRole("button", { name: "createCourse" }) as HTMLButtonElement;

  it("is disabled while the name is empty", () => {
    render(<AddCourseForm />);
    expect(submitButton().disabled).toBe(true);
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
