import { beforeEach, describe, expect, it, vi } from "vitest";

import { recordStudySessionAction } from "./sessions";

const { recordStudySession, awardXp } = vi.hoisted(() => ({
  recordStudySession: vi.fn(),
  awardXp: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/lib/data-provider", () => ({
  getDataProvider: () => ({ recordStudySession, awardXp }),
}));

const recordedSession = {
  id: "s1",
  courseId: "c1",
  kind: "review" as const,
  startedAt: "2026-10-05T10:00:00.000Z",
  minutes: 2,
};

describe("recordStudySessionAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recordStudySession.mockResolvedValue(recordedSession);
    awardXp.mockResolvedValue(undefined);
  });

  it("forwards a valid kind, elapsed duration and course", async () => {
    const result = await recordStudySessionAction("review", 90_000, " c1 ");

    expect(result).toEqual({ ok: true });
    expect(recordStudySession).toHaveBeenCalledWith({
      kind: "review",
      elapsedMs: 90_000,
      courseId: "c1",
    });
  });

  it("awards the session's XP once, keyed to the recorded session", async () => {
    await recordStudySessionAction("lesson", 90_000, "c1");

    expect(awardXp).toHaveBeenCalledTimes(1);
    expect(awardXp).toHaveBeenCalledWith({ source: "lesson", eventKey: "session:s1" });
    expect(recordStudySession.mock.invocationCallOrder[0]).toBeLessThan(
      awardXp.mock.invocationCallOrder[0],
    );
  });

  it("rejects an unknown kind without writing or awarding", async () => {
    const result = await recordStudySessionAction("gambling", 90_000);

    expect(result).toEqual({ ok: false });
    expect(recordStudySession).not.toHaveBeenCalled();
    expect(awardXp).not.toHaveBeenCalled();
  });

  it.each(["quiz", "flashcards"])("rejects %s from the client-timed study action", async (kind) => {
    expect(await recordStudySessionAction(kind, 90_000)).toEqual({ ok: false });
    expect(recordStudySession).not.toHaveBeenCalled();
    expect(awardXp).not.toHaveBeenCalled();
  });

  it("rejects a non-positive or non-numeric duration without writing or awarding", async () => {
    expect(await recordStudySessionAction("review", 0)).toEqual({ ok: false });
    expect(await recordStudySessionAction("review", -1)).toEqual({ ok: false });
    expect(await recordStudySessionAction("review", Number.NaN)).toEqual({ ok: false });
    expect(recordStudySession).not.toHaveBeenCalled();
    expect(awardXp).not.toHaveBeenCalled();
  });

  it("reports failure when the provider write throws", async () => {
    recordStudySession.mockRejectedValue(new Error("boom"));

    const result = await recordStudySessionAction("review", 90_000);

    expect(result).toEqual({ ok: false });
    expect(awardXp).not.toHaveBeenCalled();
  });

  it("records a finished mini game round and awards its XP exactly once", async () => {
    const result = await recordStudySessionAction("minigame", 2 * 60_000);

    expect(result).toEqual({ ok: true });
    expect(recordStudySession).toHaveBeenCalledWith({
      kind: "minigame",
      elapsedMs: 2 * 60_000,
      courseId: undefined,
    });
    expect(awardXp).toHaveBeenCalledTimes(1);
    expect(awardXp).toHaveBeenCalledWith({ source: "minigame", eventKey: "session:s1" });
  });

  it("still succeeds when the XP award fails (the session is already recorded)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    awardXp.mockRejectedValue(new Error("boom"));

    const result = await recordStudySessionAction("review", 90_000);

    expect(result).toEqual({ ok: true });
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});
