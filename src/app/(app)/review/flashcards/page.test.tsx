// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import messages from "../../../../../messages/vi.json";
import type { Flashcard } from "@/lib/types";
import FlashcardsPage from "./page";

const { getDueFlashcards, rateFlashcardAction, recordStudySessionAction, refresh } = vi.hoisted(() => ({
  getDueFlashcards: vi.fn(),
  rateFlashcardAction: vi.fn(),
  recordStudySessionAction: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: "flashcards") => createTranslator({ locale: "vi", messages, namespace }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/session-profile", () => ({
  getSessionProvider: () => ({ getDueFlashcards, getCourses: async () => [] }),
}));
vi.mock("@/lib/actions/flashcards", () => ({ rateFlashcardAction }));
vi.mock("@/lib/actions/sessions", () => ({ recordStudySessionAction }));

const first: Flashcard = {
  id: "first",
  courseId: "course",
  front: "First card",
  back: "First answer",
  topic: "Roadmap",
  source: "manual",
  srs: { ease: 2.5, intervalDays: 0, dueAt: "2026-11-28", reps: 0, lapses: 0 },
};
const second = { ...first, id: "second", front: "Second card", back: "Second answer" };
const copy = messages.flashcards;

async function page(search: { course?: string; topic?: string } = {}) {
  return (
    <NextIntlClientProvider locale="vi" messages={messages} timeZone="Asia/Ho_Chi_Minh">
      {await FlashcardsPage({ searchParams: Promise.resolve(search) })}
    </NextIntlClientProvider>
  );
}

function rateGood() {
  fireEvent.click(screen.getByRole("button", { name: copy.flipCta }));
  fireEvent.click(screen.getByRole("button", { name: copy.rateGood }));
}

beforeEach(() => {
  vi.resetAllMocks();
  rateFlashcardAction.mockResolvedValue({ ok: true });
  recordStudySessionAction.mockResolvedValue({ ok: true });
});

afterEach(cleanup);

describe("FlashcardsPage", () => {
  it("keeps the round when due cards change and retains completion after the final server refresh", async () => {
    getDueFlashcards.mockResolvedValue([first, second]);
    const { rerender } = render(await page());
    rateGood();
    getDueFlashcards.mockResolvedValue([second]);
    rerender(await page());
    expect(screen.getByText("1 / 2")).toBeDefined();
    expect(screen.getByText(second.front)).toBeDefined();

    rateGood();
    await waitFor(() => expect(recordStudySessionAction).toHaveBeenCalledTimes(1));
    getDueFlashcards.mockResolvedValue([]);
    rerender(await page());

    expect(screen.getByRole("heading", { name: copy.done })).toBeDefined();
    expect(screen.queryByText(/sẽ mất khi tải lại/)).toBeNull();
    expect(screen.queryByText(copy.empty)).toBeNull();
    expect(recordStudySessionAction).toHaveBeenCalledWith("review", expect.any(Number), "course");

    fireEvent.click(screen.getByRole("button", { name: copy.reviewAgain }));
    await screen.findByText(copy.empty);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(recordStudySessionAction).toHaveBeenCalledTimes(1);
  });

  it("starts a new round with the latest due cards only after the user continues", async () => {
    getDueFlashcards.mockResolvedValue([first]);
    const { rerender } = render(await page());
    rateGood();
    await waitFor(() => expect(recordStudySessionAction).toHaveBeenCalledTimes(1));
    getDueFlashcards.mockResolvedValue([second]);
    rerender(await page());
    expect(screen.queryByText(second.front)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: copy.reviewAgain }));
    await screen.findByText(second.front);
    rateGood();
    await waitFor(() => expect(recordStudySessionAction).toHaveBeenCalledTimes(2));
    expect(rateFlashcardAction.mock.calls).toEqual([["first", "good"], ["second", "good"]]);
  });

  it("preserves the empty topic guidance without recording a session", async () => {
    getDueFlashcards.mockResolvedValue([first]);
    render(await page({ course: "course", topic: "Other topic" }));

    expect(getDueFlashcards).toHaveBeenCalledWith("course");
    expect(screen.getByText(copy.filterEmptyTitle)).toBeDefined();
    expect(screen.getByRole("link", { name: copy.filterEmptyCta }).getAttribute("href")).toBe("/review");
    expect(recordStudySessionAction).not.toHaveBeenCalled();
  });
});
