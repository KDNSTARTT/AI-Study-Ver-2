// @vitest-environment jsdom
// The document page with a stub provider: the per-format preview wiring is
// the risky part (pdf -> iframe with the presigned URL, docx -> stored HTML,
// txt -> stored text, unknown id -> notFound).
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

  it("loads only the selected image and preserves it when page navigation is toggled", async () => {
    getLibraryDocument.mockResolvedValue({
      ...BASE,
      type: "pdf",
      pdfPageCount: 35,
    });

    const { container } = await renderPage("doc-1");

    const image = () => screen.getByRole("img").getAttribute("src");
    expect(image()).toBe("/library/doc-1/preview/1");
    expect(container.querySelectorAll("img")).toHaveLength(1);
    expect(container.querySelector("iframe")).toBeNull();
    const toggle = screen.getByRole("button", { name: "previewPages" });
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getAllByRole("button", { name: "previewPage" })[16]);
    expect(image()).toBe("/library/doc-1/preview/17");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(image()).toBe("/library/doc-1/preview/17");
    fireEvent.click(toggle);
    expect(screen.getAllByRole("option")).toHaveLength(20);
    fireEvent.change(screen.getByRole("combobox", { name: "previewPages" }), { target: { value: "20" } });
    expect(image()).toBe("/library/doc-1/preview/20");
    expect(screen.getByRole("button", { name: "previewNextPage" })).toHaveProperty("disabled", true);
    const downloadMore = screen.getByRole("link", { name: "previewDownloadMore" });
    expect(downloadMore.getAttribute("href")).toBe("#library-download");
    expect(container.querySelector("#library-download")?.textContent).toBe("download");
    expect(screen.getByText("previewPdfTitle")).toBeDefined();
  });

  it("shows status without requesting an image while a PDF preview is pending", async () => {
    getLibraryDocument.mockResolvedValue({ ...BASE, type: "pdf" });

    await renderPage("doc-1");

    await waitFor(() => expect(screen.getByText("previewPending")).toBeDefined());
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("keeps the zoom across page changes, clamps both ends and resets to fit", async () => {
    getLibraryDocument.mockResolvedValue({ ...BASE, type: "pdf", pdfPageCount: 3 });
    await renderPage("doc-1");
    const zoomOut = screen.getByRole<HTMLButtonElement>("button", { name: "previewZoomOut" });
    const zoomIn = screen.getByRole<HTMLButtonElement>("button", { name: "previewZoomIn" });
    const reset = screen.getByRole("button", { name: "previewResetZoom" });
    const image = () => screen.getByRole<HTMLImageElement>("img");
    const width = () => image().parentElement?.style.width;
    expect(width()).toBe("100%");
    fireEvent.click(zoomOut);
    fireEvent.click(zoomOut);
    expect(reset.textContent).toBe("80%");
    fireEvent.click(screen.getByRole("button", { name: "previewNextPage" }));
    expect(image().getAttribute("src")).toBe("/library/doc-1/preview/2");
    expect(width()).toBe("80%");
    fireEvent.click(screen.getByRole("button", { name: "previewPages" }));
    fireEvent.change(screen.getByRole("combobox", { name: "previewPages" }), { target: { value: "3" } });
    expect(image().getAttribute("src")).toBe("/library/doc-1/preview/3");
    expect(width()).toBe("80%");
    for (let step = 0; step < 5; step++) fireEvent.click(zoomOut);
    expect(zoomOut.disabled).toBe(true);
    expect(width()).toBe("40%");
    for (let step = 0; step < 12; step++) fireEvent.click(zoomIn);
    expect(zoomIn.disabled).toBe(true);
    expect(width()).toBe("150%");
    fireEvent.click(reset);
    expect(width()).toBe("100%");
  });

  it("keeps the last image proportions while the selected page loads", async () => {
    getLibraryDocument.mockResolvedValue({ ...BASE, type: "pdf", pdfPageCount: 3 });
    await renderPage("doc-1");
    const image = () => screen.getByRole<HTMLImageElement>("img");
    const frame = image().parentElement;
    function setImageSize(width: number, height: number) {
      Object.defineProperties(image(), {
        naturalWidth: { value: width }, naturalHeight: { value: height },
      });
    }

    setImageSize(800, 1200);
    fireEvent.click(screen.getByRole("button", { name: "previewNextPage" }));
    expect(image().getAttribute("src")).toBe("/library/doc-1/preview/2");
    expect(image().parentElement).toBe(frame);
    expect(frame?.style.aspectRatio).toBe("800 / 1200");
    setImageSize(1200, 900);
    fireEvent.load(image());
    expect(frame?.style.aspectRatio).toBe("1200 / 900");
    fireEvent.click(screen.getByRole("button", { name: "previewNextPage" }));
    expect(frame?.style.aspectRatio).toBe("1200 / 900");
  });

  it("shows a status if the selected image cannot load and continues to the next page", async () => {
    getLibraryDocument.mockResolvedValue({ ...BASE, type: "pdf", pdfPageCount: 2 });
    await renderPage("doc-1");
    expect(screen.queryByRole("link", { name: "previewDownloadMore" })).toBeNull();
    fireEvent.error(screen.getByRole("img"));
    expect(screen.getByText("previewPageUnavailable")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "previewNextPage" }));
    expect(screen.getByRole("img").getAttribute("src")).toBe("/library/doc-1/preview/2");
    expect(screen.queryByText("previewPageUnavailable")).toBeNull();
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
