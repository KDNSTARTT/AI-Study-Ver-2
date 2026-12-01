import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";

const { spawn } = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock("node:child_process", () => ({ spawn }));

import { MAX_PARSE_MS } from "./constants";
import { extractUploadText } from "./upload-parser";

function fakeChild() {
  return Object.assign(new EventEmitter(), { send: vi.fn(), kill: vi.fn(), pid: 123 });
}

afterEach(() => {
  vi.useRealTimers();
  spawn.mockReset();
});

describe("upload parser process", () => {
  it("returns a successful result after its parser process closes", async () => {
    const child = fakeChild();
    spawn.mockReturnValueOnce(child);
    const parse = extractUploadText("pdf", new Uint8Array([1]));
    expect(spawn).toHaveBeenCalledWith(process.execPath, [
      "--max-old-space-size=192", "scripts/parse-upload.mts",
    ], expect.objectContaining({
      env: expect.not.objectContaining({ AI_API_KEY: expect.anything() }),
    }));
    child.emit("message", { ok: true, value: { text: "text", pages: 1, wordCount: 1 } });
    child.emit("close", 0);
    await expect(parse).resolves.toMatchObject({ text: "text", pages: 1 });
  });

  it("kills a timed-out parser and holds its slot until close", async () => {
    vi.useFakeTimers();
    const first = fakeChild();
    const second = fakeChild();
    spawn.mockReturnValueOnce(first).mockReturnValueOnce(second);
    const a = expect(extractUploadText("docx", new Uint8Array([1]))).rejects.toThrow(/budget/);
    const b = expect(extractUploadText("pdf", new Uint8Array([1]))).rejects.toThrow(/budget/);
    await vi.advanceTimersByTimeAsync(MAX_PARSE_MS);
    expect(first.kill).toHaveBeenCalledWith("SIGKILL");
    expect(second.kill).toHaveBeenCalledWith("SIGKILL");
    await expect(extractUploadText("pdf", new Uint8Array([1]))).rejects.toThrow(/busy/);
    first.emit("close", null);
    second.emit("close", null);
    await Promise.all([a, b]);
  });
});
