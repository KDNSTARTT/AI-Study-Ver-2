import { describe, expect, it } from "vitest";

import {
  TEXTUAL_MATERIAL_TYPES,
  MAX_MATERIAL_BYTES,
  extractMaterialText,
  materialTypeFromName,
} from "./extract";

const encoder = new TextEncoder();

describe("materialTypeFromName", () => {
  it("detects pdf, docx and txt regardless of case", () => {
    expect(materialTypeFromName("notes.PDF")).toBe("pdf");
    expect(materialTypeFromName("bai-tap.docx")).toBe("docx");
    expect(materialTypeFromName("readme.TXT")).toBe("txt");
  });

  it("returns null for unsupported extensions and files without one", () => {
    expect(materialTypeFromName("photo.png")).toBeNull();
    expect(materialTypeFromName("archive.doc")).toBeNull();
    expect(materialTypeFromName("noextension")).toBeNull();
  });
});

describe("extractMaterialText", () => {
  it("extracts txt/paste content and counts unicode words", async () => {
    const result = await extractMaterialText(
      "txt",
      encoder.encode("  Hàm số f(x) liên tục trên R  "),
    );
    expect(result.text).toBe("Hàm số f(x) liên tục trên R");
    expect(result.pages).toBe(1);
    expect(result.wordCount).toBe(8); // Hàm, số, f, x, liên, tục, trên, R
  });

  it("rejects empty text", async () => {
    await expect(extractMaterialText("txt", encoder.encode("   "))).rejects.toThrow(
      /No text content/,
    );
  });

  it("rejects invalid UTF-8 bytes for txt", async () => {
    await expect(extractMaterialText("txt", new Uint8Array([0xff, 0xfe, 0x00]))).rejects.toThrow();
  });

  it("rejects a bogus pdf buffer", async () => {
    await expect(extractMaterialText("pdf", encoder.encode("not a pdf"))).rejects.toThrow();
  });

  it("rejects a bogus docx buffer", async () => {
    await expect(extractMaterialText("docx", encoder.encode("not a docx"))).rejects.toThrow();
  });
});

describe("constants", () => {
  it("lists exactly the textual types and the 20MB cap", () => {
    expect([...TEXTUAL_MATERIAL_TYPES].sort()).toEqual(["docx", "paste", "pdf", "txt"]);
    expect(MAX_MATERIAL_BYTES).toBe(20 * 1024 * 1024);
  });
});
