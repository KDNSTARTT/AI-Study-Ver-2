// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import FilterableSelect from "./filterable-select";

const onChange = vi.fn();

const OPTIONS = [
  { value: "school-bkhn", label: "Trường Đại học Bách khoa Hà Nội" },
  { value: "school-neu", label: "Trường Đại học Kinh tế Quốc dân" },
  { value: "school-hvnh", label: "Học viện Ngân hàng" },
];

beforeEach(() => {
  onChange.mockClear();
});

afterEach(cleanup);

function selectEl(props: Partial<React.ComponentProps<typeof FilterableSelect>> = {}) {
  return (
    <FilterableSelect
      selectLabel="filterSchool"
      searchLabel="searchSchool"
      allLabel="filterAll"
      noMatchLabel="searchNoMatch"
      value=""
      onChange={onChange}
      options={OPTIONS}
      {...props}
    />
  );
}

function renderSelect(props: Partial<React.ComponentProps<typeof FilterableSelect>> = {}) {
  return render(selectEl(props));
}

function searchEl() {
  return screen.getByLabelText("searchSchool") as HTMLInputElement;
}

function suggestions() {
  return screen.getAllByRole("option", { hidden: true }).map((o) => o.textContent);
}

describe("FilterableSelect (combobox)", () => {
  it("shows no suggestion list until the input is focused or typed into", () => {
    renderSelect();

    expect(screen.queryByRole("listbox", { hidden: true })).toBeNull();
  });

  it("lists the all-option first plus every option when opened empty", () => {
    renderSelect();

    fireEvent.focus(searchEl());

    expect(screen.getByRole("listbox", { hidden: true })).toBeTruthy();
    expect(suggestions()).toEqual([
      "filterAll",
      "Trường Đại học Bách khoa Hà Nội",
      "Trường Đại học Kinh tế Quốc dân",
      "Học viện Ngân hàng",
    ]);
  });

  it("narrows suggestions from a diacritic-insensitive, case-insensitive query", () => {
    renderSelect();

    fireEvent.focus(searchEl());
    fireEvent.change(searchEl(), { target: { value: "quoc dan" } });

    expect(suggestions()).toEqual(["filterAll", "Trường Đại học Kinh tế Quốc dân"]);
  });

  it("commits a suggestion on click: onChange fires, the label fills the input, the list closes", () => {
    const view = renderSelect();

    fireEvent.focus(searchEl());
    fireEvent.change(searchEl(), { target: { value: "quoc dan" } });
    fireEvent.click(screen.getByRole("option", { name: "Trường Đại học Kinh tế Quốc dân", hidden: true }));

    expect(onChange).toHaveBeenCalledWith("school-neu");
    // The parent echoes the pick (URL params, dialog state) — the input shows
    // the parent's value, never a local copy.
    view.rerender(selectEl({ value: "school-neu" }));
    expect(searchEl().value).toBe("Trường Đại học Kinh tế Quốc dân");
    expect(screen.queryByRole("listbox", { hidden: true })).toBeNull();
  });

  it("commits the all-option as an empty selection and clears the input", () => {
    const view = renderSelect({ value: "school-bkhn" });

    fireEvent.focus(searchEl());
    fireEvent.click(screen.getByRole("option", { name: "filterAll", hidden: true }));

    expect(onChange).toHaveBeenCalledWith("");
    view.rerender(selectEl({ value: "" }));
    expect(searchEl().value).toBe("");
  });

  it("selects with the keyboard: ArrowDown moves the active option, Enter commits it", () => {
    const view = renderSelect();

    fireEvent.focus(searchEl());
    // The initial active option is the current selection (all-option here);
    // one ArrowDown lands on the first school.
    fireEvent.keyDown(searchEl(), { key: "ArrowDown" });
    fireEvent.keyDown(searchEl(), { key: "Enter" });

    expect(onChange).toHaveBeenCalledWith("school-bkhn");
    view.rerender(selectEl({ value: "school-bkhn" }));
    expect(searchEl().value).toBe("Trường Đại học Bách khoa Hà Nội");
  });

  it("Escape closes the list without committing anything", () => {
    renderSelect();

    fireEvent.focus(searchEl());
    fireEvent.keyDown(searchEl(), { key: "Escape" });

    expect(screen.queryByRole("listbox", { hidden: true })).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("keeps the selected option in the suggestions even when the query filters it out", () => {
    renderSelect({ value: "school-bkhn" });

    fireEvent.focus(searchEl());
    fireEvent.change(searchEl(), { target: { value: "quoc dan" } });

    expect(suggestions()).toEqual([
      "filterAll",
      "Trường Đại học Kinh tế Quốc dân",
      "Trường Đại học Bách khoa Hà Nội",
    ]);
  });

  it("omits the all-option when allLabel is not provided", () => {
    renderSelect({ allLabel: undefined });

    fireEvent.focus(searchEl());

    expect(suggestions()).toEqual([
      "Trường Đại học Bách khoa Hà Nội",
      "Trường Đại học Kinh tế Quốc dân",
      "Học viện Ngân hàng",
    ]);
  });

  it("resyncs the input when the parent changes the value without a commit", () => {
    const view = renderSelect();
    const input = searchEl();

    fireEvent.focus(input);
    fireEvent.click(screen.getByRole("option", { name: "Trường Đại học Kinh tế Quốc dân", hidden: true }));
    expect(onChange).toHaveBeenCalledWith("school-neu");
    view.rerender(selectEl({ value: "school-neu" })); // the parent echoes
    expect(input.value).toBe("Trường Đại học Kinh tế Quốc dân");

    // The parent resets the value itself (a school pick clears the subject via
    // the URL; browser Back restores a previous filter) — the input must show
    // the value the parent actually holds, never a stale label.
    view.rerender(selectEl({ value: "" }));
    expect(input.value).toBe("");

    view.rerender(selectEl({ value: "school-bkhn" }));
    expect(input.value).toBe("Trường Đại học Bách khoa Hà Nội");
  });

  it("drops the typed draft when the parent changes the value externally", () => {
    const view = renderSelect();
    const input = searchEl();

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "quoc dan" } }); // draft, no commit
    expect(input.value).toBe("quoc dan");

    // e.g. browser Back restores a previous filter while the draft is open:
    // the draft belonged to the previous value, the display follows the parent.
    view.rerender(selectEl({ value: "school-bkhn" }));
    expect(input.value).toBe("Trường Đại học Bách khoa Hà Nội");
  });

  it("shows the no-match row under the all-option when the query matches nothing", () => {
    renderSelect();

    fireEvent.focus(searchEl());
    fireEvent.change(searchEl(), { target: { value: "zzzz" } });

    expect(screen.getByRole("option", { name: "filterAll", hidden: true })).toBeTruthy();
    expect(screen.getByText("searchNoMatch")).toBeDefined();
  });

  it("hides the no-match row while the selected option stays suggested", () => {
    renderSelect({ value: "school-bkhn" });

    fireEvent.focus(searchEl());
    fireEvent.change(searchEl(), { target: { value: "zzzz" } });

    expect(screen.getByRole("option", { name: "Trường Đại học Bách khoa Hà Nội", hidden: true })).toBeTruthy();
    expect(screen.queryByText("searchNoMatch")).toBeNull();
  });

  it("commits the top match, not the all-option, when Enter follows typing", () => {
    renderSelect();

    fireEvent.focus(searchEl());
    fireEvent.change(searchEl(), { target: { value: "quoc dan" } });
    fireEvent.keyDown(searchEl(), { key: "Enter" });

    expect(onChange).toHaveBeenCalledWith("school-neu");
  });

  it("commits nothing on Enter when the query matches nothing", () => {
    renderSelect();

    fireEvent.focus(searchEl());
    fireEvent.change(searchEl(), { target: { value: "zzzz" } });
    fireEvent.keyDown(searchEl(), { key: "Enter" });

    expect(onChange).not.toHaveBeenCalled();
  });
});
