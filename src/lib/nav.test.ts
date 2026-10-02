import { describe, expect, it } from "vitest";

import { activeNavHref, navHrefMatches } from "./nav";

describe("navHrefMatches", () => {
  it("matches a section href when the pathname lives under it", () => {
    expect(navHrefMatches("/courses/course-1", "/courses")).toBe(true);
    expect(navHrefMatches("/courses", "/courses")).toBe(true);
    expect(navHrefMatches("/courses-x", "/courses")).toBe(false);
  });

  it("matches the root href only exactly", () => {
    expect(navHrefMatches("/", "/")).toBe(true);
    expect(navHrefMatches("/tasks", "/")).toBe(false);
  });
});

describe("activeNavHref", () => {
  it("picks the longest matching href regardless of order", () => {
    expect(activeNavHref("/review/flashcards", ["/review", "/review/flashcards"])).toBe(
      "/review/flashcards",
    );
    expect(activeNavHref("/review/flashcards", ["/review/flashcards", "/review"])).toBe(
      "/review/flashcards",
    );
  });

  it("keeps a parent nav item active on its own page", () => {
    expect(activeNavHref("/review", ["/review", "/review/flashcards"])).toBe("/review");
  });

  it("keeps a section active on detail pages", () => {
    expect(activeNavHref("/courses/course-1", ["/", "/courses", "/tasks"])).toBe("/courses");
  });

  it("matches the root href only on /", () => {
    expect(activeNavHref("/", ["/", "/courses"])).toBe("/");
    expect(activeNavHref("/tasks", ["/", "/courses", "/tasks"])).toBe("/tasks");
  });

  it("returns null when nothing matches", () => {
    expect(activeNavHref("/nowhere", ["/", "/courses"])).toBeNull();
  });
});
