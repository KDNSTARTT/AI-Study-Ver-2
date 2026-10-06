// Server-side text extraction for uploaded materials — pure module, no Next/Supabase imports.
// PDF via unpdf, DOCX via mammoth, TXT/paste treated as UTF-8 text.

import { extractText as extractPdfText, getDocumentProxy } from "unpdf";
import mammoth from "mammoth";

import type { MaterialType } from "./types";

import { MAX_EXTRACT_CHARS, MAX_MATERIAL_BYTES, MAX_PDF_PAGES, MAX_PARSE_MS } from "./constants";

export { MAX_MATERIAL_BYTES };

export const TEXTUAL_MATERIAL_TYPES: MaterialType[] = ["pdf", "docx", "txt", "paste"];

export interface ExtractedText {
  text: string;
  pages: number;
  wordCount: number;
}

/** Rejects a parse that overruns its budget. The underlying pdf.js work keeps
 * running (an in-process parse has no abort handle), but the caller stops
 * waiting and the upload lands in the parse-failure path with its retry UX. */
export function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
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

/** Throws when extraction output exceeds the character cap: the
 * caller records the row as a parse failure with its retry UX instead of
 * storing an oversized blob. The action-side slice remains defense in depth. */
function withCap(extracted: ExtractedText): ExtractedText {
  if (extracted.text.length > MAX_EXTRACT_CHARS) {
    throw new Error(`Extracted text exceeds the ${MAX_EXTRACT_CHARS}-character cap`);
  }
  return extracted;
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
      const pdf = await withTimeout(
        getDocumentProxy(bytes),
        MAX_PARSE_MS,
        `PDF parse exceeded the ${MAX_PARSE_MS}ms budget`,
      );
      if (pdf.numPages > MAX_PDF_PAGES) {
        throw new Error(`PDF has ${pdf.numPages} pages, over the ${MAX_PDF_PAGES}-page cap`);
      }
      const { text, totalPages } = await withTimeout(
        extractPdfText(pdf, { mergePages: true }),
        MAX_PARSE_MS,
        `PDF text extraction exceeded the ${MAX_PARSE_MS}ms budget`,
      );
      const merged = text.trim();
      if (!merged) throw new Error("PDF contains no extractable text");
      return withCap({ text: merged, pages: totalPages, wordCount: countWords(merged) });
    }
    case "docx": {
      const { value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
      const merged = value.trim();
      if (!merged) throw new Error("DOCX contains no extractable text");
      return withCap({ text: merged, pages: 1, wordCount: countWords(merged) });
    }
    case "txt":
    case "paste": {
      const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      const merged = decoded.trim();
      if (!merged) throw new Error("No text content");
      return withCap({ text: merged, pages: 1, wordCount: countWords(merged) });
    }
  }
}
