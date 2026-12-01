// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import Sidebar from "./sidebar";
import viMessages from "../../../messages/vi.json";

const { pathname, searchParamsGet } = vi.hoisted(() => ({
  pathname: vi.fn<() => string>(),
  searchParamsGet: vi.fn<(key: string) => string | null>(),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => pathname(),
  useSearchParams: () => ({ get: searchParamsGet }),
}));

function localized(page: React.ReactElement) {
  return (
    <NextIntlClientProvider locale="vi" messages={viMessages} timeZone="Asia/Ho_Chi_Minh">
      {page}
    </NextIntlClientProvider>
  );
}

function minigamesHref(): string | null {
  return screen.getByRole("link", { name: "Mini games" }).getAttribute("href");
}

describe("Sidebar minigames scope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    searchParamsGet.mockReturnValue(null);
  });

  afterEach(() => {
    cleanup();
  });

  it("keeps the course scope when returning to the list from inside Mini games", () => {
    pathname.mockReturnValue("/minigames/quick");
    searchParamsGet.mockImplementation((key: string) => (key === "course" ? "course-dsa" : null));
    render(localized(<Sidebar name="Test account" summary={{ streak: 3, dueCards: 4, openTasks: 2 }} />));

    expect(minigamesHref()).toBe("/minigames?course=course-dsa");
  });

  it("links the plain hub from outside Mini games", () => {
    pathname.mockReturnValue("/");
    render(localized(<Sidebar name="Test account" summary={{ streak: 3, dueCards: 4, openTasks: 2 }} />));

    expect(minigamesHref()).toBe("/minigames");
  });

  it("links the plain hub inside Mini games when no scope is chosen", () => {
    pathname.mockReturnValue("/minigames/match");
    render(localized(<Sidebar name="Test account" summary={{ streak: 3, dueCards: 4, openTasks: 2 }} />));

    expect(minigamesHref()).toBe("/minigames");
  });
});
