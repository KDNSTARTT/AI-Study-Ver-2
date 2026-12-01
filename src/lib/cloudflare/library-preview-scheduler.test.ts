import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { spawn, d1Env, r2Env, exitHandlers, children } = vi.hoisted(() => ({
  spawn: vi.fn(),
  d1Env: vi.fn(),
  r2Env: vi.fn(),
  exitHandlers: [] as Array<() => void>,
  children: [] as Array<Record<string, unknown>>,
}));

vi.mock("node:child_process", () => ({ spawn }));
vi.mock("./config", () => ({ d1Env, r2Env }));

import {
  previewRunActive,
  resetLibraryPreviewSchedulerForTests,
  signalLibraryPreviewRun,
  startLibraryPreviewScheduler,
} from "./library-preview-scheduler";

function makeChild({ running = true } = {}) {
  exitHandlers.length = 0;
  const child = {
    exitCode: running ? null : 0,
    signalCode: null,
    killed: false,
    kill: vi.fn(() => {
      child.killed = true;
      return true;
    }),
    on: vi.fn((event: string, handler: () => void) => {
      if (event === "exit") exitHandlers.push(handler);
    }),
  };
  children.push(child);
  return child;
}

describe("library preview scheduler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    children.length = 0;
    exitHandlers.length = 0;
    spawn.mockImplementation(() => makeChild());
    d1Env.mockReturnValue({ accountId: "a" });
    r2Env.mockReturnValue({ bucket: "b" });
    vi.stubEnv("NODE_ENV", "development");
    vi.useFakeTimers();
  });

  afterEach(() => {
    resetLibraryPreviewSchedulerForTests();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("starts nothing without the storage environment", () => {
    d1Env.mockReturnValue(null);
    r2Env.mockReturnValue({});

    startLibraryPreviewScheduler();
    signalLibraryPreviewRun();
    vi.advanceTimersByTime(120_000);

    expect(spawn).not.toHaveBeenCalled();
  });

  it("does not register a timer or launch a child in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    startLibraryPreviewScheduler();
    signalLibraryPreviewRun();

    expect(vi.getTimerCount()).toBe(0);
    expect(spawn).not.toHaveBeenCalled();
  });

  it("runs the approved render command every minute and never overlaps a live pass", () => {
    d1Env.mockReturnValue({ accountId: "a" });
    r2Env.mockReturnValue({ bucket: "b" });

    startLibraryPreviewScheduler();
    vi.advanceTimersByTime(60_000);

    expect(spawn).toHaveBeenCalledTimes(1);
    expect(spawn).toHaveBeenCalledWith(process.execPath, ["--import", "tsx", "scripts/render-library-previews.mts"], {
      cwd: process.cwd(),
      stdio: "ignore",
    });
    expect(previewRunActive()).toBe(true);

    // The child is still "running": further ticks do not stack a second pass.
    vi.advanceTimersByTime(120_000);
    expect(spawn).toHaveBeenCalledTimes(1);

    // Once the pass exits, the next tick starts a fresh one.
    exitHandlers.forEach((handler) => handler());
    expect(previewRunActive()).toBe(false);
    vi.advanceTimersByTime(60_000);
    expect(spawn).toHaveBeenCalledTimes(2);
  });

  it("signals one immediate run and skips overlapping signals", () => {
    signalLibraryPreviewRun();
    signalLibraryPreviewRun();
    signalLibraryPreviewRun();
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(previewRunActive()).toBe(true);

    exitHandlers.forEach((handler) => handler());
    expect(previewRunActive()).toBe(false);
    signalLibraryPreviewRun();
    expect(spawn).toHaveBeenCalledTimes(2);
  });

  it("treats a finished child as inactive and starts a fresh pass", () => {
    spawn.mockImplementationOnce(() => makeChild({ running: false }));
    signalLibraryPreviewRun();
    expect(spawn).toHaveBeenCalledTimes(1);

    // The child has already exited: another signal may start a new pass.
    signalLibraryPreviewRun();
    expect(spawn).toHaveBeenCalledTimes(2);
    expect(children).toHaveLength(2);
  });

  it("kills a stalled child after 90 seconds and waits for exit before replacing it", () => {
    const child = makeChild();
    spawn.mockReturnValueOnce(child);
    startLibraryPreviewScheduler();
    signalLibraryPreviewRun();

    vi.advanceTimersByTime(89_999);
    expect(child.kill).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(child.kill).toHaveBeenCalledExactlyOnceWith("SIGKILL");

    vi.advanceTimersByTime(30_000);
    expect(spawn).toHaveBeenCalledTimes(1);
    exitHandlers.forEach((handler) => handler());
    vi.advanceTimersByTime(60_000);
    expect(spawn).toHaveBeenCalledTimes(2);
  });

  it("shares the timer and live child across separately evaluated copies of the scheduler", async () => {
    startLibraryPreviewScheduler();
    vi.advanceTimersByTime(60_000);

    vi.resetModules();
    const actionScheduler = await import("./library-preview-scheduler");
    actionScheduler.startLibraryPreviewScheduler();
    actionScheduler.signalLibraryPreviewRun();

    expect(spawn).toHaveBeenCalledTimes(1);
    expect(actionScheduler.previewRunActive()).toBe(true);
    expect(vi.getTimerCount()).toBe(2); // Recovery interval and the child's deadline.
  });
});
