// @vitest-environment jsdom
// Page tests with a stub provider: the browse page is a thin server
// composition, so the stub proves the wiring (catalog -> filters, documents
// -> cards, empty state) without a database.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getLibraryCatalog, getLibraryDocuments } = vi.hoisted(() => ({
  getLibraryCatalog: vi.fn(),
  getLibraryDocuments: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => "vi",
}));

vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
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
  getSessionProvider: () => ({ getLibraryCatalog, getLibraryDocuments }),
}));

vi.mock("@/components/library/upload-library-dialog", () => ({
  default: () => <div data-testid="upload-dialog" />,
}));

import LibraryPage from "./page";

const CATALOG = {
  schools: [{ id: "s1", name: "Trường A", shortName: "TA" }],
  subjects: [{ id: "sub1", name: "Giải tích" }],
};
const CARD = {
  id: "doc-1",
  title: "Tài liệu demo",
  type: "txt" as const,
  wordCount: 120,
  downloadsCount: 3,
  schoolId: "s1",
  schoolName: "Trường A",
  subjectId: "sub1",
  subjectName: "Giải tích",
  createdAt: "2026-10-20T00:00:00Z",
};

beforeEach(() => {
  getLibraryCatalog.mockReset().mockResolvedValue(CATALOG);
  getLibraryDocuments.mockReset().mockResolvedValue([CARD]);
});

afterEach(cleanup);

describe("LibraryPage (browse)", () => {
  it("renders the header, the filters and one card per document", async () => {
    const { container } = render(await LibraryPage({ searchParams: Promise.resolve({}) }));

    await waitFor(() => expect(screen.getByText("Tài liệu demo")).toBeDefined());
    expect(screen.getByText("title")).toBeDefined();
    expect(screen.getByText("count")).toBeDefined();
    // Task 9 combobox: the filters are search inputs until opened.
    expect(screen.getByLabelText("searchSchool")).toBeDefined();
    expect(screen.getByLabelText("searchSubject")).toBeDefined();
    // the card links to the document page
    const link = Array.from(container.querySelectorAll("a")).find((a) =>
      a.getAttribute("href")?.includes("/library/doc-1"),
    );
    expect(link).toBeDefined();
    // the browse cards never carry preview payloads
    expect(container.textContent).not.toContain("previewHtml");
  });

  it("passes the URL filters through to the provider query", async () => {
    render(
      await LibraryPage({
        searchParams: Promise.resolve({ school: "s1", subject: "sub1" }),
      }),
    );

    await waitFor(() =>
      expect(getLibraryDocuments).toHaveBeenCalledWith({ schoolId: "s1", subjectId: "sub1" }),
    );
  });

  it("shows the empty state when the filtered library has no documents", async () => {
    getLibraryDocuments.mockResolvedValue([]);

    render(await LibraryPage({ searchParams: Promise.resolve({ school: "s1" }) }));

    await waitFor(() => expect(screen.getByText("emptyTitle")).toBeDefined());
    expect(screen.getByText("emptyHint")).toBeDefined();
  });
});
