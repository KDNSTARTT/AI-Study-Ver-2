// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { downloadLibraryDocumentAction } = vi.hoisted(() => ({
  downloadLibraryDocumentAction: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/lib/actions/library", () => ({
  downloadLibraryDocumentAction,
}));

import DownloadButton from "./download-button";

beforeEach(() => {
  downloadLibraryDocumentAction.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("DownloadButton", () => {
  it("nudges the browser to the presigned URL and shows the started note", async () => {
    downloadLibraryDocumentAction.mockResolvedValueOnce({ ok: true, url: "https://r2/signed" });
    const clicks: string[] = [];
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function (this: HTMLAnchorElement) {
        clicks.push(this.href);
      });

    render(<DownloadButton documentId="doc-1" />);
    fireEvent.click(screen.getByRole("button", { name: "download" }));

    await waitFor(() =>
      expect(downloadLibraryDocumentAction).toHaveBeenCalledWith("doc-1"),
    );
    await waitFor(() => expect(clicks).toEqual(["https://r2/signed"]));
    expect(screen.getByText("downloadDone")).toBeDefined();
    clickSpy.mockRestore();
  });

  it("renders the data-only wallet rejection with the next weekly drip and level-up bundle", async () => {
    downloadLibraryDocumentAction.mockResolvedValueOnce({
      ok: false,
      reason: "insufficientCredits",
      wallet: {
        balance: 0,
        level: 3,
        xp: 1020,
        xpToNextLevel: 480,
        nextLevelUpAmount: 30,
        weeklyAmount: 2,
      },
    });

    render(<DownloadButton documentId="doc-1" />);
    fireEvent.click(screen.getByRole("button", { name: "download" }));

    await waitFor(() => expect(screen.getByText("walletZeroTitle")).toBeDefined());
    const panel = screen.getByRole("alert").textContent ?? "";
    expect(panel).toContain("walletBalance");
    expect(panel).toContain("walletNextWeekly");
    expect(panel).toContain("walletNextLevel");
    expect(screen.queryByText("downloadDone")).toBeNull();
  });

  it("omits the next-grant lines a level-1 wallet does not have", async () => {
    downloadLibraryDocumentAction.mockResolvedValueOnce({
      ok: false,
      reason: "insufficientCredits",
      wallet: {
        balance: 0,
        level: 1,
        xp: 120,
        xpToNextLevel: 380,
        nextLevelUpAmount: 5,
        weeklyAmount: 0,
      },
    });

    render(<DownloadButton documentId="doc-1" />);
    fireEvent.click(screen.getByRole("button", { name: "download" }));

    await waitFor(() => expect(screen.getByRole("alert")).toBeDefined());
    const panel = screen.getByRole("alert").textContent ?? "";
    expect(panel).toContain("walletBalance");
    expect(panel).toContain("walletNextLevel");
    expect(panel).not.toContain("walletNextWeekly");
  });

  it("maps the notFound outcome to the failure alert", async () => {
    downloadLibraryDocumentAction.mockResolvedValueOnce({ ok: false, reason: "notFound" });

    render(<DownloadButton documentId="doc-1" />);
    fireEvent.click(screen.getByRole("button", { name: "download" }));

    await waitFor(() => expect(screen.getByText("downloadFailed")).toBeDefined());
  });

  it("restarts the five-second notice on another refusal and allows closing it", async () => {
    vi.useFakeTimers();
    downloadLibraryDocumentAction.mockResolvedValue({
      ok: false,
      reason: "insufficientCredits",
      wallet: { balance: 0, level: 1, xp: 0, xpToNextLevel: 500, nextLevelUpAmount: 5, weeklyAmount: 0 },
    });
    render(<DownloadButton documentId="doc-1" />);
    const download = screen.getByRole("button", { name: "download" });

    await act(async () => fireEvent.click(download));
    expect(screen.getByRole("alert")).toBeDefined();
    act(() => vi.advanceTimersByTime(4_000));
    await act(async () => fireEvent.click(download));
    act(() => vi.advanceTimersByTime(1_000));
    expect(screen.getByRole("alert")).toBeDefined();
    act(() => vi.advanceTimersByTime(3_999));
    expect(screen.getByRole("alert")).toBeDefined();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByRole("alert")).toBeNull();

    await act(async () => fireEvent.click(download));
    fireEvent.click(screen.getByRole("button", { name: "close" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
