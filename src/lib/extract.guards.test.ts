import { describe, expect, it, vi } from "vitest";

// Real caps (the 1M character cap is exercised for real); only the parse
// timeout is shrunk so the race test settles in milliseconds.
vi.mock("./constants", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./constants")>();
  return { ...actual, MAX_PARSE_MS: 20 };
});

vi.mock("unpdf", () => ({
  getDocumentProxy: vi.fn(),
  extractText: vi.fn(),
}));

vi.mock("mammoth", () => ({
  default: { extractRawText: vi.fn() },
}));

import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";

import { extractMaterialText, withTimeout } from "./extract";

const mockedGetDocumentProxy = vi.mocked(getDocumentProxy);
const mockedExtractText = vi.mocked(extractText);
const mockedExtractRawText = vi.mocked(mammoth.extractRawText);

const encoder = new TextEncoder();

describe("withTimeout", () => {
  it("passes the result through when the promise settles in time", async () => {
    await expect(withTimeout(Promise.resolve("ok"), 50, "late")).resolves.toBe("ok");
  });

  it("rejects with the given message when the promise overruns the budget", async () => {
    await expect(withTimeout(new Promise(() => {}), 5, "too slow")).rejects.toThrow("too slow");
  });
});

describe("extractMaterialText guards (audit F4)", () => {
  it("rejects a pdf over the page cap before extracting text", async () => {
    mockedGetDocumentProxy.mockResolvedValue({ numPages: 301 } as never);
    mockedExtractText.mockResolvedValue({ text: ["x"], totalPages: 301 } as never);

    await expect(extractMaterialText("pdf", new Uint8Array([1]))).rejects.toThrow(/page cap/);
    expect(mockedExtractText).not.toHaveBeenCalled();
  });

  it("rejects a pdf whose parse overruns the timeout", async () => {
    mockedGetDocumentProxy.mockReturnValue(new Promise(() => {}) as never);

    await expect(extractMaterialText("pdf", new Uint8Array([1]))).rejects.toThrow(/exceeded/);
  });

  it("rejects a docx whose parse overruns the timeout (audit run 1: unbudgeted parse)", async () => {
    mockedExtractRawText.mockReturnValue(new Promise(() => {}));

    await expect(extractMaterialText("docx", new Uint8Array([1]))).rejects.toThrow(
      /DOCX parse exceeded/,
    );
  });

  it("still extracts an ordinary docx under every cap", async () => {
    mockedExtractRawText.mockResolvedValue({ value: "  nội dung tài liệu  ", messages: [] });

    const result = await extractMaterialText("docx", new Uint8Array([1]));

    expect(result).toEqual({ text: "nội dung tài liệu", pages: 1, wordCount: 4 });
  });

  it("rejects extracted text over the character cap", async () => {
    const oversized = encoder.encode("x".repeat(1_000_001));

    await expect(extractMaterialText("txt", oversized)).rejects.toThrow(/character cap/);
  });

  it("still extracts an ordinary pdf under every cap", async () => {
    mockedGetDocumentProxy.mockResolvedValue({ numPages: 1 } as never);
    mockedExtractText.mockResolvedValue({ text: ["  nội dung bài giảng  "], totalPages: 1 } as never);

    const result = await extractMaterialText("pdf", new Uint8Array([1]));

    expect(result).toEqual({ text: "nội dung bài giảng", pages: 1, wordCount: 4, pdfPageStarts: [0] });
  });
});
