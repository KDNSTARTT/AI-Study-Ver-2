// Server-side text extraction for uploaded materials — pure module, no Next/Supabase imports.
// PDF via unpdf, DOCX via mammoth, TXT/paste treated as UTF-8 text.

import { extractText as extractPdfText, getDocumentProxy } from "unpdf";
import mammoth from "mammoth";

import type { MaterialType } from "./types";

import { MAX_MATERIAL_BYTES } from "./constants";

export { MAX_MATERIAL_BYTES };

export const TEXTUAL_MATERIAL_TYPES: MaterialType[] = ["pdf", "docx", "txt", "paste"];

export interface ExtractedText {
  text: string;
  pages: number;
  wordCount: number;
}

export function countWords(text: string): number {
  const matches = text.trim().match(/[\p{L}\p{N}']+/gu);
  return matches ? matches.length : 0;
}

/** Detect the material type from a file name; null when unsupported. */
export function materialTypeFromName(name: string): MaterialType | null {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  switch (ext) {
    case "pdf":
      return "pdf";
    case "docx":
      return "docx";
    case "txt":
      return "txt";
    default:
      return null;
  }
}

/**
 * Extract text from uploaded bytes. Throws on parse failures
 * (empty PDF, corrupt DOCX, invalid UTF-8) so the caller can
 * land the row in `error` with the message.
 */
export async function extractMaterialText(
  type: MaterialType,
  bytes: Uint8Array,
): Promise<ExtractedText> {
  switch (type) {
    case "pdf": {
      const pdf = await getDocumentProxy(bytes);
      const { text, totalPages } = await extractPdfText(pdf, { mergePages: true });
      const merged = text.trim();
      if (!merged) throw new Error("PDF contains no extractable text");
      return { text: merged, pages: totalPages, wordCount: countWords(merged) };
    }
    case "docx": {
      const { value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
      const merged = value.trim();
      if (!merged) throw new Error("DOCX contains no extractable text");
      return { text: merged, pages: 1, wordCount: countWords(merged) };
    }
    case "txt":
    case "paste": {
      const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      const merged = decoded.trim();
      if (!merged) throw new Error("No text content");
      return { text: merged, pages: 1, wordCount: countWords(merged) };
    }
  }
}
