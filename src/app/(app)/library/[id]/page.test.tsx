// @vitest-environment jsdom
// The document page with a stub provider: the per-format preview wiring is
// the risky part (pdf -> iframe with the presigned URL, docx -> stored HTML,
// txt -> stored text, unknown id -> notFound).
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getLibraryDocument, notFound } = vi.hoisted(() => ({
  getLibraryDocument: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("next/navigation", () => ({ notFound }));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => "vi",
}));

vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));

vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...rest
  }: {
    children: React.ReactNode;
    href: string;
  } & Record<string, unknown>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/lib/session-profile", () => ({
  getSessionProvider: () => ({ getLibraryDocument }),
}));

vi.mock("@/lib/actions/library", () => ({
  downloadLibraryDocumentAction: vi.fn(),
  reportLibraryDocumentAction: vi.fn(),
}));

import LibraryDocumentPage from "./page";

const BASE = {
  id: "doc-1",
  title: "Tài liệu demo",
  wordCount: 120,
  downloadsCount: 3,
  schoolId: "s1",
  schoolName: "Trường A",
  subjectId: "sub1",
  subjectName: "Giải tích",
  createdAt: "2026-10-20T00:00:00Z",
};

beforeEach(() => {
  getLibraryDocument.mockReset();
});

afterEach(cleanup);

async function renderPage(id: string, filters: { school?: string; subject?: string } = {}) {
  const element = await LibraryDocumentPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve(filters) });
  return render(element);
}

describe("LibraryDocumentPage", () => {
  it("restores the directory selection from a fresh preview URL", async () => {
    getLibraryDocument.mockResolvedValue({ ...BASE, type: "txt", text: "Content" });
    await renderPage("doc-1", { school: "s1", subject: "sub1" });
    expect(screen.getByRole("link", { name: "backToLibrary" }).getAttribute("href"))
      .toBe("/library?school=s1&subject=sub1");
  });
  it("renders the txt document's stored text", async () => {
    getLibraryDocument.mockResolvedValue({ ...BASE, type: "txt", text: "nội dung txt" });

    const { container } = await renderPage("doc-1");

    await waitFor(() => expect(screen.getByText("nội dung txt")).toBeDefined());
    expect(screen.getByText("previewTxtTitle")).toBeDefined();
    expect(container.querySelector("iframe")).toBeNull();
  });

  it("renders the docx document's upload-time HTML", async () => {
    getLibraryDocument.mockResolvedValue({
      ...BASE,
      type: "docx",
      previewHtml: "<h2>Cây BST</h2><p>định nghĩa</p>",
    });

    const { container } = await renderPage("doc-1");

    await waitFor(() => expect(container.querySelector(".docx-preview h2")).toBeDefined());
    expect(container.querySelector(".docx-preview")?.textContent).toContain("Cây BST");
  });

  it("renders the pdf document in an iframe on its presigned URL", async () => {
    getLibraryDocument.mockResolvedValue({
      ...BASE,
      type: "pdf",
      previewUrl: "https://r2.example/signed",
    });

    const { container } = await renderPage("doc-1");

    await waitFor(() => {
      const iframe = container.querySelector("iframe");
      expect(iframe?.getAttribute("src")).toBe("https://r2.example/signed");
    });
    expect(screen.getByText("previewPdfTitle")).toBeDefined();
  });

  it("shows the unavailable note for a pdf without a presigned URL (mock mode)", async () => {
    getLibraryDocument.mockResolvedValue({ ...BASE, type: "pdf" });

    await renderPage("doc-1");

    await waitFor(() => expect(screen.getByText("previewUnavailable")).toBeDefined());
  });

  it("404s when the provider refuses the id (missing or removed)", async () => {
    getLibraryDocument.mockRejectedValue(new Error("Library document not found: doc-9"));

    // notFound() is Next's control-flow throw — assert it propagates.
    await expect(renderPage("doc-9")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalled();
  });

  it("mounts the download and report controls", async () => {
    getLibraryDocument.mockResolvedValue({ ...BASE, type: "txt", text: "nội dung" });

    await renderPage("doc-1");

    await waitFor(() => expect(screen.getByRole("button", { name: "download" })).toBeDefined());
    expect(screen.getByRole("button", { name: "report" })).toBeDefined();
  });
});
