import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  downloadLibraryDocumentAction,
  loadMoreLibraryDocumentsAction,
  reportLibraryDocumentAction,
  uploadLibraryDocumentAction,
} from "./library";

const { downloadLibraryDocument, getLibraryDocuments, reportLibraryDocument, findLibraryDocumentByHash, createLibraryDocument, chatJSON } =
  vi.hoisted(() => ({
    downloadLibraryDocument: vi.fn(),
    getLibraryDocuments: vi.fn(),
    reportLibraryDocument: vi.fn(async () => {}),
    findLibraryDocumentByHash: vi.fn(async (): Promise<{ id: string } | null> => null),
    createLibraryDocument: vi.fn(),
    chatJSON: vi.fn(),
  }));

const { extractMaterialText, convertDocxToHtml } = vi.hoisted(() => ({
  extractMaterialText: vi.fn(),
  convertDocxToHtml: vi.fn(async () => "<p>html</p>"),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/lib/data-provider", () => ({
  getDataProvider: () => ({ downloadLibraryDocument, getLibraryDocuments, reportLibraryDocument, findLibraryDocumentByHash, createLibraryDocument }),
}));

vi.mock("@/lib/upload-parser", () => ({
  extractUploadText: extractMaterialText,
  convertUploadDocxToHtml: convertDocxToHtml,
}));

vi.mock("@/lib/ai/chat", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  chatJSON,
}));

const { afterCallbacks, signalLibraryPreviewRun } = vi.hoisted(() => ({
  afterCallbacks: [] as Array<() => void>,
  signalLibraryPreviewRun: vi.fn(),
}));

vi.mock("next/server", () => ({
  after: vi.fn((callback: () => void) => {
    afterCallbacks.push(callback);
  }),
}));

vi.mock("@/lib/cloudflare/library-preview-scheduler", () => ({ signalLibraryPreviewRun }));

it("loads a bounded continuation with both filters and rejects invalid cursors", async () => {
  getLibraryDocuments.mockClear().mockResolvedValue([]);
  const cursor = { id: "doc-11", createdAt: "2026-11-27T10:00:00Z" };
  await expect(loadMoreLibraryDocumentsAction("school", "subject", { ...cursor, createdAt: "invalid" })).resolves.toBeNull();
  expect(getLibraryDocuments).not.toHaveBeenCalled();
  await expect(loadMoreLibraryDocumentsAction("school", "subject", cursor)).resolves.toEqual({
    documents: [], nextCursor: null,
  });
  expect(getLibraryDocuments).toHaveBeenCalledWith({ schoolId: "school", subjectId: "subject" }, { limit: 13, cursor });
});

describe("downloadLibraryDocumentAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("passes the wallet result through untouched (data-only, i18n-safe)", async () => {
    downloadLibraryDocument.mockResolvedValueOnce({
      ok: true,
      url: "https://r2.example/signed",
    });

    await expect(downloadLibraryDocumentAction("doc-1")).resolves.toEqual({
      ok: true,
      url: "https://r2.example/signed",
    });
    expect(downloadLibraryDocument).toHaveBeenCalledWith("doc-1");
  });

  it("carries the insufficient-credits rejection and its wallet info", async () => {
    downloadLibraryDocument.mockResolvedValueOnce({
      ok: false,
      reason: "insufficientCredits",
      wallet: { balance: 0, level: 1, xp: 0, xpToNextLevel: 500, nextLevelUpAmount: 5, weeklyAmount: 0 },
    });

    const result = await downloadLibraryDocumentAction("doc-1");
    expect(result).toMatchObject({ ok: false, reason: "insufficientCredits", wallet: { balance: 0 } });
  });

  it("maps a missing document throw to the notFound result", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    downloadLibraryDocument.mockRejectedValueOnce(new Error("Library document not found: doc-9"));

    const result = await downloadLibraryDocumentAction("doc-9");

    expect(result).toEqual({ ok: false, reason: "notFound" });
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});

describe("reportLibraryDocumentAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns ok and revalidates the document page", async () => {
    await expect(reportLibraryDocumentAction("doc-1")).resolves.toEqual({ ok: true as const });
    expect(reportLibraryDocument).toHaveBeenCalledWith("doc-1");
  });

  it("maps a missing document throw to the notFound result", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    reportLibraryDocument.mockRejectedValueOnce(new Error("Library document not found: doc-9"));

    await expect(reportLibraryDocumentAction("doc-9")).resolves.toEqual({
      ok: false as const,
      reason: "notFound",
    });
    errorSpy.mockRestore();
  });
});

// ---------- uploadLibraryDocumentAction (phase 9c Task 7: two-layer gate) ----------

function uploadForm(overrides?: { file?: File | null; schoolId?: string; subjectId?: string; courseCode?: string }) {
  const formData = new FormData();
  formData.set("schoolId", overrides?.schoolId ?? "school-a");
  formData.set("subjectId", overrides?.subjectId ?? "subject-a");
  if (overrides?.courseCode) formData.set("courseCode", overrides.courseCode);
  if (overrides?.file !== null) {
    formData.set("file", overrides?.file ?? new File(["nội dung"], "tai-lieu.txt", { type: "text/plain" }));
  }
  return formData;
}

const GOOD_EXTRACTION = { text: "nội dung bài học đầy đủ cho gate", pages: 1, wordCount: 60 };
const ACCEPT_REVIEW = {
  verdict: "accept",
  reason: "Tài liệu là bài giảng đầy đủ.",
  suggestedTitle: "Giải tích 2: Chuỗi số",
  suggestedSubject: "Giải tích",
};

describe("uploadLibraryDocumentAction — deterministic gate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    extractMaterialText.mockResolvedValue(GOOD_EXTRACTION);
    chatJSON.mockResolvedValue(ACCEPT_REVIEW);
    createLibraryDocument.mockResolvedValue({ id: "doc-new", xpAwarded: true });
  });

  it("rejects a form without the catalog fields before touching anything", async () => {
    await expect(uploadLibraryDocumentAction(uploadForm({ schoolId: "" }))).resolves.toEqual({
      ok: false,
      error: "missingCatalog",
    });
    expect(extractMaterialText).not.toHaveBeenCalled();
    expect(chatJSON).not.toHaveBeenCalled();
  });

  it("rejects an unsupported file type", async () => {
    await expect(
      uploadLibraryDocumentAction(uploadForm({ file: new File(["x"], "virus.exe") })),
    ).resolves.toEqual({ ok: false, error: "unsupportedFile" });
    expect(extractMaterialText).not.toHaveBeenCalled();
  });

  it("rejects a file over the size cap", async () => {
    const big = new File(["x"], "big.pdf", { type: "application/pdf" });
    Object.defineProperty(big, "size", { value: 21 * 1024 * 1024 });

    await expect(uploadLibraryDocumentAction(uploadForm({ file: big }))).resolves.toEqual({
      ok: false,
      error: "fileTooLarge",
    });
    expect(extractMaterialText).not.toHaveBeenCalled();
  });

  it("maps a scanned-only PDF (no text layer) to its own rejection", async () => {
    extractMaterialText.mockRejectedValueOnce(new Error("PDF contains no extractable text"));

    await expect(
      uploadLibraryDocumentAction(uploadForm({ file: new File(["x"], "scan.pdf") })),
    ).resolves.toEqual({ ok: false, error: "noTextLayer" });
    expect(chatJSON).not.toHaveBeenCalled();
  });

  it("maps other extraction failures to parseFail", async () => {
    extractMaterialText.mockRejectedValueOnce(new Error("corrupt docx"));

    await expect(
      uploadLibraryDocumentAction(uploadForm({ file: new File(["x"], "hong.docx") })),
    ).resolves.toEqual({ ok: false, error: "parseFail" });
  });

  it("rejects under the 50-word floor", async () => {
    extractMaterialText.mockResolvedValueOnce({ text: "quá ngắn", pages: 1, wordCount: 10 });

    await expect(uploadLibraryDocumentAction(uploadForm())).resolves.toEqual({
      ok: false,
      error: "wordCountTooLow",
    });
    expect(chatJSON).not.toHaveBeenCalled();
  });

  it("rejects a duplicate by byte hash before the AI review", async () => {
    findLibraryDocumentByHash.mockResolvedValueOnce({ id: "lib-existing" });

    const result = await uploadLibraryDocumentAction(uploadForm());

    expect(result).toEqual({ ok: false, error: "duplicate" });
    expect(findLibraryDocumentByHash).toHaveBeenCalledWith(expect.stringMatching(/^[0-9a-f]{64}$/));
    expect(chatJSON).not.toHaveBeenCalled();
    expect(createLibraryDocument).not.toHaveBeenCalled();
  });

  it("rejects an over-cap DOCX HTML preview with the compress-or-split message", async () => {
    convertDocxToHtml.mockResolvedValueOnce("<p>" + "x".repeat(2_000_001) + "</p>");
    extractMaterialText.mockResolvedValueOnce({ text: "nội dung docx", pages: 1, wordCount: 120 });

    await expect(
      uploadLibraryDocumentAction(uploadForm({ file: new File(["x"], "tai-lieu.docx") })),
    ).resolves.toEqual({ ok: false, error: "htmlTooLarge" });
    expect(chatJSON).not.toHaveBeenCalled();
  });
});

describe("uploadLibraryDocumentAction — AI review layer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    extractMaterialText.mockResolvedValue(GOOD_EXTRACTION);
    createLibraryDocument.mockResolvedValue({ id: "doc-new", xpAwarded: true });
  });

  it("stores an accepted upload with the AI's title and returns the XP outcome", async () => {
    chatJSON.mockResolvedValueOnce(ACCEPT_REVIEW);

    const result = await uploadLibraryDocumentAction(uploadForm({ courseCode: "MI2021" }));

    expect(result).toEqual({ ok: true, id: "doc-new", xpAwarded: true, suggestedSubject: "Giải tích" });
    expect(chatJSON).toHaveBeenCalledTimes(1);
    expect(createLibraryDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        schoolId: "school-a",
        subjectId: "subject-a",
        courseCode: "MI2021",
        title: "Giải tích 2: Chuỗi số",
        type: "txt",
        contentType: "text/plain",
        rawText: "nội dung bài học đầy đủ cho gate",
        wordCount: 60,
      }),
    );
  });

  it("surfaces the AI's reject reason and stores nothing", async () => {
    chatJSON.mockResolvedValueOnce({
      verdict: "reject",
      reason: "Văn bản chỉ chứa quảng cáo.",
      suggestedTitle: "Quảng cáo",
      suggestedSubject: "Không rõ",
    });

    const result = await uploadLibraryDocumentAction(uploadForm());

    expect(result).toEqual({
      ok: false,
      error: "aiRejected",
      aiReason: "Văn bản chỉ chứa quảng cáo.",
      suggestedSubject: "Không rõ",
    });
    expect(createLibraryDocument).not.toHaveBeenCalled();
  });

  it("fails soft on a gateway error (aiFailed) and stores nothing", async () => {
    chatJSON.mockRejectedValueOnce(new Error("AI request timed out after 60s"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await uploadLibraryDocumentAction(uploadForm());

    expect(result).toEqual({ ok: false, error: "aiFailed" });
    expect(createLibraryDocument).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("maps a provider write failure to unknown", async () => {
    chatJSON.mockResolvedValueOnce(ACCEPT_REVIEW);
    createLibraryDocument.mockRejectedValueOnce(new Error("db down"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(uploadLibraryDocumentAction(uploadForm())).resolves.toEqual({
      ok: false,
      error: "unknown",
    });
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("db down"));
    errorSpy.mockRestore();
  });

  it("derives the content type from the extension, not the browser's file.type (audit #4)", async () => {
    chatJSON.mockResolvedValueOnce(ACCEPT_REVIEW);
    // A browser can hand a PDF an empty MIME type.
    const pdfNoMime = new File(["%PDF-1.4"], "tai-lieu.pdf", { type: "" });

    await uploadLibraryDocumentAction(uploadForm({ file: pdfNoMime }));

    expect(createLibraryDocument).toHaveBeenCalledWith(
      expect.objectContaining({ type: "pdf", contentType: "application/pdf" }),
    );
  });
});

describe("uploadLibraryDocumentAction — preview render signal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NODE_ENV", "development");
    afterCallbacks.length = 0;
    extractMaterialText.mockResolvedValue(GOOD_EXTRACTION);
    chatJSON.mockResolvedValue(ACCEPT_REVIEW);
    createLibraryDocument.mockResolvedValue({ id: "doc-new", xpAwarded: true });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("signals the background renderer right after a PDF publication commits", async () => {
    const result = await uploadLibraryDocumentAction(
      uploadForm({ file: new File(["%PDF-1.4"], "tai-lieu.pdf", { type: "application/pdf" }) }),
    );

    expect(result).toMatchObject({ ok: true, id: "doc-new" });
    expect(afterCallbacks).toHaveLength(1);
    // The response returns first; the signal runs after() it.
    afterCallbacks[0]();
    expect(signalLibraryPreviewRun).toHaveBeenCalledTimes(1);
  });

  it("does not signal for a text document", async () => {
    await uploadLibraryDocumentAction(uploadForm());

    expect(afterCallbacks).toHaveLength(0);
    expect(signalLibraryPreviewRun).not.toHaveBeenCalled();
  });

  it("publishes a PDF without scheduling a local render in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const result = await uploadLibraryDocumentAction(
      uploadForm({ file: new File(["%PDF-1.4"], "tai-lieu.pdf", { type: "application/pdf" }) }),
    );

    expect(result).toMatchObject({ ok: true, id: "doc-new" });
    expect(afterCallbacks).toHaveLength(0);
  });
});
  it("stops before extraction and review when the authorized lookup fails", async () => {
    findLibraryDocumentByHash.mockRejectedValueOnce(new Error("Lookup failed"));
    await expect(uploadLibraryDocumentAction(uploadForm())).resolves.toEqual({
      ok: false,
      error: "unknown",
    });
    expect(extractMaterialText).not.toHaveBeenCalled();
    expect(chatJSON).not.toHaveBeenCalled();
  });
