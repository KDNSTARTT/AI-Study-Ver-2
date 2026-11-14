"use client";

import { useId, useRef, useState } from "react";

/**
 * A combobox (Task 9): type and matching suggestions open right below the
 * input, Google-style; pick one with a click or the keyboard. Built for the
 * library catalogs — 155 schools / 138 subjects are too many to scroll.
 * The matcher is case-insensitive and diacritic-insensitive, so a query typed
 * without diacritics still finds the diacritics-bearing catalog entry, because
 * that is how the catalogs get typed in practice.
 *
 * Behavior contract: the optional all-option is always the first suggestion
 * (picking it clears the filter); a selected option stays suggested even when
 * the query filters it out; committing fills the input with the picked label;
 * focusing selects the text so typing replaces it. After typing, the first
 * real match is the active option, so Enter commits it (the all-option is one
 * ArrowUp away); a query matching nothing shows the no-match row under the
 * all-option. When the parent changes the value without a commit through this
 * component (a school pick resets the subject via the URL; browser Back), the
 * input resyncs to it. Filtering happens client-side over data the page
 * already carries; the parent keeps full ownership of the value.
 */

type Option = { value: string; label: string };

export default function FilterableSelect({
  selectLabel,
  searchLabel,
  allLabel,
  noMatchLabel,
  value,
  onChange,
  options,
  className = "",
}: {
  /** The select's name in the listbox label (and the old select's aria-label). */
  selectLabel: string;
  /** Placeholder and accessible name of the combobox input. */
  searchLabel: string;
  /** The always-first clear-filter suggestion; omit when no all-option exists. */
  allLabel?: string;
  /** The empty-suggestion row when the query matches nothing. */
  noMatchLabel: string;
  value: string;
  onChange: (value: string) => void;
  options: Option[];
  className?: string;
}) {
  // `query` holds only the user's typed draft; when the user is not editing
  // (not dirty), the input displays the label of the parent's current value —
  // the parent keeps full ownership of the value, including its display.
  const [query, setQuery] = useState("");
  // The committed label sits in the input before the user types; until they
  // do, the dropdown shows the FULL list (focus = browse), and only typed
  // text narrows it.
  const [dirty, setDirty] = useState(false);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  // A value the parent changed WITHOUT a commit through this component (a
  // school pick resets the subject via the URL; browser Back restores a
  // previous filter) outdates any typed draft, so the draft is dropped and
  // the display derives from the parent's value again. State adjusted during
  // render against the last seen value (the React "adjust state when a prop
  // changes" pattern).
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    setQuery("");
    setDirty(false);
    setActiveIndex(-1);
  }
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);

  // đ (\u0111) and Đ (\u0110) fold to "d" so "Đại học" matches "dai hoc"; the
  // escapes keep the i18n guard's no-literal-Vietnamese rule happy.
  const normalize = (text: string) =>
    text
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\u0111/g, "d")
      .replace(/\u0110/g, "D")
      .toLowerCase();

  const needle = dirty ? normalize(query) : "";
  const selected = options.find((option) => option.value === value);
  // Not editing: the input shows the parent's value, never a local copy of it.
  const shown = dirty ? query : (selected?.label ?? "");
  const matches = needle
    ? options.filter((option) => normalize(option.label).includes(needle))
    : options;
  const suggested =
    needle && selected && !matches.includes(selected) ? [...matches, selected] : matches;
  const items: Option[] =
    allLabel !== undefined ? [{ value: "", label: allLabel }, ...suggested] : suggested;

  function activeLabel(item: Option | undefined): string {
    return item ? `${listId}-${item.value || "all"}` : "";
  }

  function commit(item: Option) {
    onChange(item.value);
    // The display derives from the parent's echoed value again; clear the
    // draft so nothing stale covers it.
    setQuery("");
    setDirty(false);
    setOpen(false);
    setActiveIndex(-1);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        setActiveIndex(items.findIndex((item) => item.value === value));
        return;
      }
      setActiveIndex((index) =>
        event.key === "ArrowDown"
          ? Math.min(index + 1, items.length - 1)
          : Math.max(index - 1, 0),
      );
    } else if (event.key === "Enter") {
      if (!open) return; // no list, no hijack: the form's own Enter applies
      event.preventDefault();
      const item = items[activeIndex];
      if (item) commit(item);
    } else if (event.key === "Escape") {
      setOpen(false);
      setActiveIndex(-1);
    }
  }

  return (
    <div
      ref={rootRef}
      className={`relative flex flex-col gap-1.5 ${className}`}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setOpen(false);
          setActiveIndex(-1);
        }
      }}
    >
      <input
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && items[activeIndex] ? activeLabel(items[activeIndex]) : undefined}
        aria-autocomplete="list"
        aria-label={searchLabel}
        placeholder={searchLabel}
        className="input w-full"
        value={shown}
        onFocus={(event) => {
          event.currentTarget.select();
          setOpen(true);
          setActiveIndex(items.findIndex((item) => item.value === value));
        }}
        onChange={(event) => {
          setQuery(event.target.value);
          setDirty(true);
          setOpen(true);
          // Google-style: after typing, the first real match is active, so
          // Enter commits it; the all-option is one ArrowUp away. With no
          // match the index points nowhere and Enter commits nothing.
          setActiveIndex(allLabel !== undefined ? 1 : 0);
        }}
        onKeyDown={handleKeyDown}
      />
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label={selectLabel}
          className="absolute top-full z-20 mt-1 max-h-64 w-full overflow-auto rounded-[var(--r-btn)] border border-[var(--border)] bg-[var(--surface)] py-1 shadow-[var(--shadow-card)]"
        >
          {items.map((item, index) => (
            <li
              key={item.value || "all"}
              id={activeLabel(item)}
              role="option"
              aria-selected={item.value === value}
              className={`cursor-pointer px-3 py-2 text-[13.5px] font-bold ${
                index === activeIndex ? "bg-primary-soft text-primary" : "text-[var(--ink)]"
              } ${item.value === value ? "underline decoration-primary/60 underline-offset-2" : ""}`}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => commit(item)}
            >
              {item.label}
            </li>
          ))}
          {suggested.length === 0 && needle !== "" && (
            <li className="text-muted cursor-default px-3 py-2 text-[13.5px] font-bold" aria-live="polite">
              {noMatchLabel}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
