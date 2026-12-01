// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

import LibraryFilters from "./library-filters";
import UniversityDirectory from "./university-directory";

const SCHOOLS = [
  { id: "school-bkhn", name: "Trường Đại học Bách khoa Hà Nội", shortName: "Bách khoa Hà Nội", documentCount: 18 },
  { id: "school-neu", name: "Trường Đại học Kinh tế Quốc dân", documentCount: 0 },
];
const SUBJECTS = [
  { id: "subject-ctdl", name: "Cấu trúc dữ liệu và giải thuật" },
  { id: "subject-vi-mo", name: "Kinh tế vi mô" },
];

beforeEach(() => {
  push.mockClear();
});

afterEach(cleanup);

const schoolId = "school-bkhn";
const subjectId = "subject-ctdl";

describe("LibraryFilters", () => {
  it("shows full school names in the directory", () => {
    render(<UniversityDirectory schools={SCHOOLS} />);
    expect(screen.getByRole("heading", { name: SCHOOLS[0].name })).toBeDefined();
    expect(screen.getByRole("heading", { name: SCHOOLS[1].name })).toBeDefined();
  });

  it("narrows the directory and links to a school without carrying an old subject", () => {
    render(<UniversityDirectory schools={SCHOOLS} />);
    fireEvent.change(screen.getByLabelText("searchSchool"), { target: { value: "quoc dan" } });
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link", { name: /Trường Đại học Kinh tế Quốc dân/ }).getAttribute("href"))
      .toBe("/library?school=school-neu");
  });

  it("narrows the subject suggestions from the search box", () => {
    render(<LibraryFilters schoolId={schoolId} subjectId={subjectId} subjects={SUBJECTS} />);

    fireEvent.focus(screen.getByLabelText("searchSubject"));
    fireEvent.change(screen.getByLabelText("searchSubject"), { target: { value: "vi mo" } });

    const options = screen.getAllByRole("option", { hidden: true }).map((o) => o.textContent);
    expect(options).toEqual(["filterAll", "Kinh tế vi mô", "Cấu trúc dữ liệu và giải thuật"]);
  });

  it("restores the selected subject from server props", () => {
    const { rerender } = render(<LibraryFilters schoolId={schoolId} subjectId={subjectId} subjects={SUBJECTS} />);
    const input = screen.getByRole<HTMLInputElement>("combobox");
    expect(input.value).toBe(SUBJECTS[0].name);
    rerender(<LibraryFilters schoolId={schoolId} subjectId={SUBJECTS[1].id} subjects={SUBJECTS} />);
    expect(input.value).toBe(SUBJECTS[1].name);
    fireEvent.focus(input);
    expect(screen.getByRole("option", { name: SUBJECTS[1].name }).getAttribute("aria-selected")).toBe("true");
  });

  it("keeps the school when clearing the subject filter", () => {
    render(<LibraryFilters schoolId={schoolId} subjectId={subjectId} subjects={SUBJECTS} />);
    fireEvent.focus(screen.getByLabelText("searchSubject"));
    fireEvent.click(screen.getByRole("option", { name: "filterAll" }));
    expect(push).toHaveBeenCalledWith("/library?school=school-bkhn");
  });

  it("keeps the school and pushes the subject param on a subject pick", () => {
    render(<LibraryFilters schoolId={schoolId} subjectId={subjectId} subjects={SUBJECTS} />);

    fireEvent.focus(screen.getByLabelText("searchSubject"));
    fireEvent.click(screen.getByRole("option", { name: "Kinh tế vi mô", hidden: true }));

    expect(push).toHaveBeenCalledWith("/library?school=school-bkhn&subject=subject-vi-mo");
  });
});
