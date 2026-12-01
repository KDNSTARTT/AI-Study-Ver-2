import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { startLibraryPreviewScheduler } = vi.hoisted(() => ({
  startLibraryPreviewScheduler: vi.fn(),
}));

vi.mock("./lib/cloudflare/library-preview-scheduler", () => ({ startLibraryPreviewScheduler }));

import { register } from "./instrumentation";

describe("instrumentation register", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NODE_ENV", "development");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("starts the preview scheduler on the Node.js runtime", async () => {
    process.env.NEXT_RUNTIME = "nodejs";
    await register();
    expect(startLibraryPreviewScheduler).toHaveBeenCalledTimes(1);
  });

  it("does nothing on other runtimes", async () => {
    process.env.NEXT_RUNTIME = "edge";
    await register();
    expect(startLibraryPreviewScheduler).not.toHaveBeenCalled();
  });

  it("does not start the scheduler in production Node.js", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    await register();
    expect(startLibraryPreviewScheduler).not.toHaveBeenCalled();
  });
});
