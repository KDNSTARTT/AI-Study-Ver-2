// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { reportLibraryDocumentAction } = vi.hoisted(() => ({
  reportLibraryDocumentAction: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/lib/actions/library", () => ({
  reportLibraryDocumentAction,
}));

import ReportButton from "./report-button";

beforeEach(() => {
  reportLibraryDocumentAction.mockReset();
  reportLibraryDocumentAction.mockResolvedValue({ ok: true });
});

afterEach(cleanup);

describe("ReportButton", () => {
  it("reports once and flips to the done state (a repeat report is a provider no-op)", async () => {
    render(<ReportButton documentId="doc-1" />);
    fireEvent.click(screen.getByRole("button", { name: "report" }));

    await waitFor(() => expect(reportLibraryDocumentAction).toHaveBeenCalledWith("doc-1"));
    await waitFor(() => expect(screen.getByText("reportDone")).toBeDefined());
    expect(screen.getByRole("button", { name: "report" })).toHaveProperty("disabled", true);

    fireEvent.click(screen.getByRole("button", { name: "report" }));
    expect(reportLibraryDocumentAction).toHaveBeenCalledTimes(1);
  });

  it("lands on the same done state when the document is already gone", async () => {
    reportLibraryDocumentAction.mockResolvedValue({ ok: false, reason: "notFound" });

    render(<ReportButton documentId="doc-1" />);
    fireEvent.click(screen.getByRole("button", { name: "report" }));

    await waitFor(() => expect(screen.getByText("reportDone")).toBeDefined());
  });
});
