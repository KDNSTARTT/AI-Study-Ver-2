// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams("school=school-bkhn&subject=subject-ctdl"),
}));

import LibraryFilters from "./library-filters";

const SCHOOLS = [
  { id: "school-bkhn", name: "Trường Đại học Bách khoa Hà Nội", shortName: "Bách khoa Hà Nội" },
  { id: "school-neu", name: "Trường Đại học Kinh tế Quốc dân" },
];
const SUBJECTS = [
  { id: "subject-ctdl", name: "Cấu trúc dữ liệu và giải thuật" },
  { id: "subject-vi-mo", name: "Kinh tế vi mô" },
];

beforeEach(() => {
  push.mockClear();
});

afterEach(cleanup);

describe("LibraryFilters", () => {
  it("suggests the full school name, never the short name, with the current filter picked", () => {
    render(<LibraryFilters schools={SCHOOLS} subjects={SUBJECTS} />);

    fireEvent.focus(screen.getByLabelText("searchSchool"));
    const options = screen.getAllByRole("option", { hidden: true }).map((o) => o.textContent);
    // The full name, never the short name: the user asked for it verbatim.
    expect(options).toEqual(["filterAll", "Trường Đại học Bách khoa Hà Nội", "Trường Đại học Kinh tế Quốc dân"]);
    const selected = screen.getAllByRole("option", { hidden: true }).find(
      (o) => o.textContent === "Trường Đại học Bách khoa Hà Nội",
    );
    expect(selected?.getAttribute("aria-selected")).toBe("true");
  });

  it("narrows the school suggestions from the search box and pushes the params on pick", () => {
    render(<LibraryFilters schools={SCHOOLS} subjects={SUBJECTS} />);

    fireEvent.focus(screen.getByLabelText("searchSchool"));
    fireEvent.change(screen.getByLabelText("searchSchool"), { target: { value: "quoc dan" } });
    // The full name, plus the currently selected school which stays suggested.
    const options = screen.getAllByRole("option", { hidden: true }).map((o) => o.textContent);
    expect(options).toEqual(["filterAll", "Trường Đại học Kinh tế Quốc dân", "Trường Đại học Bách khoa Hà Nội"]);

    fireEvent.click(screen.getByRole("option", { name: "Trường Đại học Kinh tế Quốc dân", hidden: true }));
    expect(push).toHaveBeenCalledWith("/library?school=school-neu");
  });

  it("narrows the subject suggestions from the search box", () => {
    render(<LibraryFilters schools={SCHOOLS} subjects={SUBJECTS} />);

    fireEvent.focus(screen.getByLabelText("searchSubject"));
    fireEvent.change(screen.getByLabelText("searchSubject"), { target: { value: "vi mo" } });

    const options = screen.getAllByRole("option", { hidden: true }).map((o) => o.textContent);
    expect(options).toEqual(["filterAll", "Kinh tế vi mô", "Cấu trúc dữ liệu và giải thuật"]);
  });

  it("pushes the school param and resets the subject when a school is picked", () => {
    render(<LibraryFilters schools={SCHOOLS} subjects={SUBJECTS} />);

    fireEvent.focus(screen.getByLabelText("searchSchool"));
    fireEvent.click(screen.getByRole("option", { name: "Trường Đại học Kinh tế Quốc dân", hidden: true }));

    expect(push).toHaveBeenCalledWith("/library?school=school-neu");
  });

  it("pushes the plain path when the all-option is picked", () => {
    render(<LibraryFilters schools={SCHOOLS} subjects={SUBJECTS} />);

    fireEvent.focus(screen.getByLabelText("searchSchool"));
    fireEvent.click(screen.getAllByRole("option", { hidden: true })[0]);

    expect(push).toHaveBeenCalledWith("/library");
  });

  it("keeps the school and pushes the subject param on a subject pick", () => {
    render(<LibraryFilters schools={SCHOOLS} subjects={SUBJECTS} />);

    fireEvent.focus(screen.getByLabelText("searchSubject"));
    fireEvent.click(screen.getByRole("option", { name: "Kinh tế vi mô", hidden: true }));

    expect(push).toHaveBeenCalledWith("/library?school=school-bkhn&subject=subject-vi-mo");
  });
});
