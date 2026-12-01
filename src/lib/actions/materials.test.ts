import { beforeEach, describe, expect, it, vi } from "vitest";

import { MAX_MATERIAL_TEXT } from "@/lib/constants";
import { PrivateStorageError } from "@/lib/private-storage";

import { createMaterialAction } from "./materials";

const { createMaterial, extractMaterialText, getCourse } = vi.hoisted(() => ({
  createMaterial: vi.fn(async () => ({})),
  extractMaterialText: vi.fn(),
  getCourse: vi.fn(async () => ({})),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/lib/data-provider", () => ({
  getDataProvider: () => ({ createMaterial, getCourse }),
}));

vi.mock("@/lib/extract", () => ({
  MAX_MATERIAL_BYTES: 20 * 1024 * 1024,
  countWords: (text: string) => text.trim().match(/[\p{L}\p{N}']+/gu)?.length ?? 0,
}));
vi.mock("@/lib/upload-parser", () => ({ extractUploadText: extractMaterialText }));

describe("createMaterialAction", () => {
  it("checks course access before extracting uploaded files", async () => {
    getCourse.mockRejectedValueOnce(new Error("Course unavailable"));
    const form = new FormData();
    form.set("courseId", "c1");
    form.set("file", new File(["test"], "file.txt"));
    expect(await createMaterialAction(form)).toEqual({ ok: false, error: "unknown" });
    expect(extractMaterialText).not.toHaveBeenCalled();
    expect(createMaterial).not.toHaveBeenCalled();
  });
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each(["storageLimit", "storageReconciling"] as const)("reports %s to the upload dialog", async (reason) => {
    createMaterial.mockRejectedValueOnce(new PrivateStorageError(reason));
    extractMaterialText.mockResolvedValue({ text: "extracted" });
    const form = new FormData();
    form.set("courseId", "c1");
    form.set("file", new File(["test"], "file.txt"));
    expect(await createMaterialAction(form)).toEqual({ ok: false, error: reason });
  });

  it("logs and returns unknown when the provider write fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    // once-only: the file's beforeEach clears calls but not implementations,
    // so a sticky rejection would leak into the tests below.
    createMaterial.mockRejectedValueOnce(new Error("db down"));
    const formData = new FormData();
    formData.set("courseId", "c1");
    formData.set("text", "nội dung bài học");

    const result = await createMaterialAction(formData);

    expect(result).toEqual({ ok: false, error: "unknown" });
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("db down"));
    errorSpy.mockRestore();
  });

  it("slices oversized paste text to the material text cap", async () => {
    const formData = new FormData();
    formData.set("courseId", "c1");
    formData.set("text", "x".repeat(MAX_MATERIAL_TEXT + 1));

    await createMaterialAction(formData);

    expect(createMaterial).toHaveBeenCalledWith(
      expect.objectContaining({ text: "x".repeat(MAX_MATERIAL_TEXT) }),
    );
  });

  it("slices oversized extracted file text to the raw_text CHECK ceiling", async () => {
    // The 0003 CHECK rejects raw_text above 1M chars; a big-but-valid file
    // must store truncated instead of failing the insert with "unknown".
    // Sizes are hardcoded so the test pins the DB contract (a missing
    // constant must not turn both sides into empty strings).
    extractMaterialText.mockResolvedValue({
      text: "x".repeat(1_000_010),
      pages: 3,
      wordCount: 10,
    });
    const formData = new FormData();
    formData.set("courseId", "c1");
    formData.set(
      "file",
      new File([new Uint8Array([1])], "sach.txt", { type: "text/plain" }),
    );

    await createMaterialAction(formData);

    expect(createMaterial).toHaveBeenCalledWith(
      expect.objectContaining({ text: "x".repeat(1_000_000) }),
    );
  });

  it("paste flow passes the word count computed from the text", async () => {
    const formData = new FormData();
    formData.set("courseId", "c1");
    formData.set("text", "một hai ba");

    const res = await createMaterialAction(formData);

    expect(res).toEqual({ ok: true });
    expect(createMaterial).toHaveBeenCalledWith(
      expect.objectContaining({
        courseId: "c1",
        type: "paste",
        text: "một hai ba",
        wordCount: 3,
      }),
    );
  });

  it("file upload forwards the file MIME type to the provider", async () => {
    extractMaterialText.mockResolvedValue({ text: "trích xuất", pages: 2, wordCount: 2 });
    const formData = new FormData();
    formData.set("courseId", "c1");
    formData.set(
      "file",
      new File([new Uint8Array([1, 2, 3])], "tai-lieu.pdf", { type: "application/pdf" }),
    );

    const res = await createMaterialAction(formData);

    expect(res).toEqual({ ok: true });
    expect(createMaterial).toHaveBeenCalledWith(
      expect.objectContaining({
        courseId: "c1",
        type: "pdf",
        contentType: "application/pdf",
        fileBytes: expect.any(Uint8Array),
        text: "trích xuất",
        pages: 2,
        wordCount: 2,
      }),
    );
  });

  it("rejects an oversized file before touching extraction or the provider", async () => {
    const formData = new FormData();
    formData.set("courseId", "c1");
    formData.set(
      "file",
      new File([new Uint8Array(20 * 1024 * 1024 + 1)], "big.pdf", { type: "application/pdf" }),
    );

    const res = await createMaterialAction(formData);

    expect(res).toEqual({ ok: false, error: "fileTooLarge" });
    expect(extractMaterialText).not.toHaveBeenCalled();
    expect(createMaterial).not.toHaveBeenCalled();
  });

  it("rejects unsupported file types", async () => {
    const formData = new FormData();
    formData.set("courseId", "c1");
    formData.set(
      "file",
      new File([new Uint8Array([1])], "photo.png", { type: "image/png" }),
    );

    const res = await createMaterialAction(formData);

    expect(res).toEqual({ ok: false, error: "unsupportedFile" });
    expect(createMaterial).not.toHaveBeenCalled();
  });
});
