// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getLibraryCatalog, getLibraryDocuments, loadMore, push } = vi.hoisted(() => ({
  getLibraryCatalog: vi.fn(),
  getLibraryDocuments: vi.fn(),
  loadMore: vi.fn(),
  push: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: { count: number }) =>
    values ? `${key}:${values.count}` : key,
  useLocale: () => "vi",
}));

vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/actions/library", () => ({ loadMoreLibraryDocumentsAction: loadMore }));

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
  schools: [
    { id: "s1", name: "Đại học Bách khoa", shortName: "ĐHBK", documentCount: 13 },
    { id: "empty", name: "Trường chưa có bài", documentCount: 0 },
    { id: "removed", name: "Trường chỉ có bài đã gỡ", documentCount: 0 },
  ],
  subjects: [{ id: "sub1", name: "Giải tích" }, { id: "sub2", name: "Vật lý" }],
};
const CARD = {
  id: "doc-1",
  title: "Tài liệu demo",
  type: "txt" as const,
  wordCount: 120,
  downloadsCount: 3,
  schoolId: "s1",
  schoolName: "Đại học Bách khoa",
  subjectId: "sub1",
  subjectName: "Giải tích",
  createdAt: "2026-10-20T00:00:00Z",
};

beforeEach(() => {
  getLibraryCatalog.mockReset().mockResolvedValue(CATALOG);
  getLibraryDocuments.mockReset().mockResolvedValue([CARD]);
  loadMore.mockReset();
  push.mockReset();
});

afterEach(cleanup);

describe("LibraryPage (browse)", () => {
  it("lists all schools with published counts and searches names and abbreviations", async () => {
    render(await LibraryPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("heading", { name: "title" })).toBeDefined();
    expect(screen.getByTestId("upload-dialog")).toBeDefined();
    expect(screen.getByText("count:13")).toBeDefined();
    expect(screen.getAllByText("count:0")).toHaveLength(2);
    expect(screen.getByRole("link", { name: /Trường chưa có bài/ }).getAttribute("href")).toBe("/library?school=empty");
    expect(screen.getByRole("link", { name: /Trường chỉ có bài đã gỡ/ }).getAttribute("href")).toBe("/library?school=removed");
    expect(getLibraryDocuments).not.toHaveBeenCalled();

    const search = screen.getByRole("searchbox", { name: "searchSchool" });
    for (const query of ["Đại học Bách khoa", "dai hoc bach khoa", "ĐHBK", "dhbk"]) {
      fireEvent.change(search, { target: { value: query } });
      expect(screen.getByRole("link", { name: /Đại học Bách khoa/ }).getAttribute("href")).toBe("/library?school=s1");
      expect(screen.queryByRole("link", { name: /Trường chưa có bài/ })).toBeNull();
    }
    fireEvent.change(search, { target: { value: "nothing matches" } });
    expect(screen.getByText("searchNoMatch")).toBeDefined();
  });

  it("loads a filtered first batch and carries the same filters to the preview", async () => {
    render(
      await LibraryPage({
        searchParams: Promise.resolve({ school: "s1", subject: "sub1" }),
      }),
    );

    await waitFor(() =>
      expect(getLibraryDocuments).toHaveBeenCalledWith({ schoolId: "s1", subjectId: "sub1" }, { limit: 13 }),
    );
    expect(screen.getByRole("heading", { level: 1, name: "Đại học Bách khoa" })).toBeDefined();
    expect(screen.getByTestId("upload-dialog")).toBeDefined();
    expect(screen.getByLabelText("searchSubject")).toBeDefined();
    expect(screen.getByRole("link", { name: /Tài liệu demo/ }).getAttribute("href"))
      .toBe("/library/doc-1?school=s1&subject=sub1");
  });

  it.each(["empty", "removed"])("shows the school empty state for %s", async (school) => {
    getLibraryDocuments.mockResolvedValue([]);

    render(await LibraryPage({ searchParams: Promise.resolve({ school }) }));

    await waitFor(() => expect(screen.getByText("emptyTitle")).toBeDefined());
    expect(screen.queryByRole("button", { name: "showMore" })).toBeNull();
  });

  it("appends the next page, then resets the loaded list when the subject changes", async () => {
    getLibraryDocuments.mockResolvedValue(Array.from({ length: 13 }, (_, i) => ({
      ...CARD, id: `initial-${i}`, title: `Initial ${i}`,
    })));
    loadMore.mockResolvedValue({
      documents: [{ ...CARD, id: "continuation", title: "Continuation" }],
      nextCursor: null,
    });
    const page = (subject: string) => LibraryPage({ searchParams: Promise.resolve({ school: "s1", subject }) });
    const rendered = render(await page("sub1"));
    const button = screen.getByRole("button", { name: "showMore" });
    expect(screen.queryByText("Initial 12")).toBeNull();
    fireEvent.click(button);
    await screen.findByText("Continuation");
    expect(loadMore).toHaveBeenCalledWith("s1", "sub1", { id: "initial-11", createdAt: CARD.createdAt });
    expect(screen.getByText("Initial 0")).toBeDefined();
    expect(screen.queryByRole("button", { name: "showMore" })).toBeNull();

    const filter = screen.getByLabelText("searchSubject");
    fireEvent.focus(filter);
    fireEvent.click(screen.getByRole("option", { name: "Vật lý" }));
    expect(push).toHaveBeenCalledWith("/library?school=s1&subject=sub2");
    getLibraryDocuments.mockResolvedValue([{ ...CARD, id: "physics", title: "Physics" }]);
    rendered.rerender(await page("sub2"));
    expect(screen.getByText("Physics")).toBeDefined();
    expect(screen.queryByText("Continuation")).toBeNull();
    expect(screen.queryByText("Initial 0")).toBeNull();
  });
});
