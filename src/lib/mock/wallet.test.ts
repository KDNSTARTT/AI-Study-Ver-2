import { describe, expect, it } from "vitest";

import { mockDataProvider } from "./data";

describe("mock download wallet", () => {
  it("repeats Account visits without duplicating grants or spending", async () => {
    const first = await mockDataProvider.getDownloadWallet();
    const second = await mockDataProvider.getDownloadWallet();
    expect(second.balance).toBe(first.balance);
    expect(second.level).toBe(first.level);
    expect(second.xp).toBe(first.xp);
    expect(second).toMatchObject({
      balance: first.balance,
      xp: first.xp,
      weeklyAmount: first.weeklyAmount,
    });
  });
});
