import { describe, expect, it, vi } from "vitest";

import { getSessionProvider } from "./session-profile";

const { NotSignedInError, getDataProvider, redirect } = vi.hoisted(() => {
  class NotSignedInError extends Error {
    constructor() {
      super("Not signed in");
      this.name = "NotSignedInError";
    }
  }
  return {
    NotSignedInError,
    getDataProvider: vi.fn(),
    redirect: vi.fn((path: string) => {
      throw new Error(`NEXT_REDIRECT:${path}`);
    }),
  };
});

vi.mock("@/lib/data-provider", () => ({ NotSignedInError, getDataProvider }));
vi.mock("next/navigation", () => ({ redirect }));

// Phase 8 Task 7, audit-Task-4 T1: with a stale cookie the middleware passes
// but EVERY provider read throws NotSignedInError, so pages reading the
// provider directly raced the layout's getSessionProfile redirect into the
// error boundary (proven live). getSessionProvider is the shared guarded
// read: any method's NotSignedInError becomes the /sign-in redirect.

describe("getSessionProvider", () => {
  it("redirects /sign-in when a read method sees NotSignedInError", async () => {
    getDataProvider.mockReturnValue({
      getTasks: async () => {
        throw new NotSignedInError();
      },
    });

    await expect(getSessionProvider().getTasks()).rejects.toThrow(/NEXT_REDIRECT:\/sign-in/);
    expect(redirect).toHaveBeenCalledWith("/sign-in");
  });

  it("guards mutations the same way as reads", async () => {
    getDataProvider.mockReturnValue({
      deleteTutorConversation: async () => {
        throw new NotSignedInError();
      },
    });

    await expect(getSessionProvider().deleteTutorConversation("c1")).rejects.toThrow(
      /NEXT_REDIRECT:\/sign-in/,
    );
  });

  it("rethrows real data errors untouched (no redirect)", async () => {
    getDataProvider.mockReturnValue({
      getTasks: async () => {
        throw new Error("D1 down");
      },
    });

    await expect(getSessionProvider().getTasks()).rejects.toThrow("D1 down");
    expect(redirect).not.toHaveBeenCalled();
  });

  it("passes resolved values through untouched", async () => {
    const tasks = [{ id: "t1" }];
    getDataProvider.mockReturnValue({ getTasks: async () => tasks });

    await expect(getSessionProvider().getTasks()).resolves.toBe(tasks);
  });
});
