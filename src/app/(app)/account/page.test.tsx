// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import AccountPage from "./page";
import viMessages from "../../../../messages/vi.json";

const { getDownloadWallet } = vi.hoisted(() => ({
  getDownloadWallet: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/auth/current-user", () => ({
  getAuthUserRow: async () => ({
    email: "student@example.com",
    full_name: null,
    password_hash: "scrypt-hash",
  }),
}));
vi.mock("@/lib/auth/password", () => ({ hasUsablePassword: () => true }));
vi.mock("@/lib/data-provider", () => ({
  displayNameFromAuthUser: () => "Test account",
  NotSignedInError: class NotSignedInError extends Error {},
}));
vi.mock("@/lib/session-profile", () => ({
  getSessionProfile: async () => ({ xp: 1200, streakCurrent: 4 }),
  getSessionProvider: () => ({
    getPrivateStorageUsage: async () => ({ bytes: 0, pendingReconciliation: false }),
    getDownloadWallet,
  }),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: "auth") =>
    createTranslator({ locale: "vi", messages: viMessages, namespace }),
  getFormatter: async () => ({ number: (value: number) => String(value) }),
}));
vi.mock("@/components/auth/change-password-form", () => ({ default: () => null }));

function rowValue(label: string): string | undefined {
  const row = screen.getByText(label).closest("div");
  return row?.querySelector("dd")?.textContent ?? undefined;
}

describe("AccountPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getDownloadWallet.mockResolvedValue({
      balance: 12,
      level: 3,
      xp: 1200,
      xpToNextLevel: 300,
      nextLevelUpAmount: 30,
      weeklyAmount: 2,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("shows the remaining original downloads next to the level and storage rows", async () => {
    render(await AccountPage());

    expect(screen.getByText("Cấp độ")).toBeTruthy();
    expect(rowValue("Cấp độ")).toBe("3");
    expect(rowValue("Lượt tải gốc còn lại")).toBe("12");
    expect(getDownloadWallet).toHaveBeenCalledTimes(1);
  });

  it("displays an explicit zero when no download credit is left", async () => {
    getDownloadWallet.mockResolvedValue({
      balance: 0,
      level: 1,
      xp: 0,
      xpToNextLevel: 500,
      nextLevelUpAmount: 5,
      weeklyAmount: 0,
    });
    render(await AccountPage());

    expect(rowValue("Lượt tải gốc còn lại")).toBe("0");
  });
});
