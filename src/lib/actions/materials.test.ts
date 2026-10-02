import { beforeEach, describe, expect, it, vi } from "vitest";

import { createMaterialAction } from "./materials";

const { createMaterial, extractMaterialText } = vi.hoisted(() => ({
  createMaterial: vi.fn(async () => ({})),
  extractMaterialText: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/lib/data-provider", () => ({
  getDataProvider: () => ({ createMaterial }),
}));

vi.mock("@/lib/extract", () => ({
  MAX_MATERIAL_BYTES: 20 * 1024 * 1024,
  extractMaterialText,
  countWords: (text: string) => text.trim().match(/[\p{L}\p{N}']+/gu)?.length ?? 0,
}));

describe("createMaterialAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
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
