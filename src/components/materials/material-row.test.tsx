// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import MaterialRow from "./material-row";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/actions/ai", () => ({ analyzeMaterialAction: vi.fn(), generateLessonAction: vi.fn() }));
vi.mock("./delete-content-button", () => ({ default: () => null }));

afterEach(cleanup);

it.each([
  ["AI request failed: fetch failed", "aiFailed"],
  ["aiFailed", "aiFailed"],
  ["parseFail", "parseFail"],
])("renders a localized error and keeps retry available for %s", (errorMessage, label) => {
  render(<MaterialRow lessonEntry="materials" material={{
    id: "m1",
    courseId: "c1",
    name: "Reading",
    type: "txt",
    status: "error",
    uploadedAt: "2026-11-28T00:00:00Z",
    errorMessage,
  }} />);
  expect(screen.getByText(label)).toBeDefined();
  expect(screen.queryByText("AI request failed: fetch failed")).toBeNull();
  expect(screen.getByRole("button", { name: "reanalyze" })).toBeDefined();
});
