import { spawn, type ChildProcess } from "node:child_process";

import { d1Env, r2Env } from "./config";

// Phase 11 Task 2: the app hosts the approved preview-render schedule. The
// runner stays the approved command (`scripts/render-library-previews.mts`,
// Node 24 + tsx) spawned as a supervised child, so the native render stack
// never enters the server bundle and the command's own budgets keep working.
// The D1 lease arbitrates across processes; this module only prevents one
// process from stacking children on itself.

const SCHEDULE_MS = 60_000;
const CHILD_TIMEOUT_MS = 90_000;
const RENDER_SCRIPT = "scripts/render-library-previews.mts";

type SchedulerState = {
  active: ChildProcess | null;
  interval?: NodeJS.Timeout;
};

// Next bundles instrumentation and server actions separately in the same process.
const schedulerKey = Symbol.for("ai-study.libraryPreviewScheduler");
const processGlobal = globalThis as typeof globalThis & { [schedulerKey]?: SchedulerState };
const state = (processGlobal[schedulerKey] ??= { active: null });

/** True while a render pass owned by this process is still running. */
export function previewRunActive(): boolean {
  const child = state.active;
  return child !== null && child.exitCode === null && child.signalCode === null;
}

/** Tests only: clears the in-process active child between cases. */
export function resetLibraryPreviewSchedulerForTests(): void {
  clearInterval(state.interval);
  state.interval = undefined;
  state.active = null;
}

function canRenderLocally(): boolean {
  return process.env.NODE_ENV === "development" && Boolean(d1Env() && r2Env());
}

/** One immediate best-effort render pass; skipped when a pass is already running. */
export function signalLibraryPreviewRun(): void {
  if (!canRenderLocally() || previewRunActive()) return;
  const child = spawn(process.execPath, ["--import", "tsx", RENDER_SCRIPT], {
    cwd: process.cwd(),
    stdio: "ignore",
  });
  state.active = child;
  // A synchronous native stall also blocks the deadline inside the child.
  const deadline = setTimeout(() => {
    if (state.active === child && previewRunActive()) child.kill("SIGKILL");
  }, CHILD_TIMEOUT_MS).unref();
  const clear = () => {
    clearTimeout(deadline);
    if (state.active === child) state.active = null;
  };
  child.on("exit", clear);
  child.on("error", () => {
    if (child.pid === undefined) clear();
  });
}

/** The periodic recovery run: picks up missed signals, interrupted renders and temporary failures. */
export function startLibraryPreviewScheduler(): void {
  if (state.interval || !canRenderLocally()) return;
  state.interval = setInterval(signalLibraryPreviewRun, SCHEDULE_MS).unref();
}
