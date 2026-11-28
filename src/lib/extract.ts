// Server-side text extraction for uploaded materials — pure module, no Next/Supabase imports.
// PDF via unpdf, DOCX via mammoth, TXT/paste treated as UTF-8 text.

import { extractText as extractPdfText, getDocumentProxy } from "unpdf";
import mammoth from "mammoth";

import type { MaterialType } from "./types";

import {
  MAX_EXTRACT_CHARS,
  MAX_MATERIAL_BYTES,
  MAX_PDF_PAGES,
  MAX_PARSE_MS,
} from "./constants.ts";

export { MAX_MATERIAL_BYTES };

export const TEXTUAL_MATERIAL_TYPES: MaterialType[] = ["pdf", "docx", "txt", "paste"];

export interface ExtractedText {
  text: string;
  pages: number;
  wordCount: number;
  pdfPageStarts?: number[];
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

/** Throws when extraction output exceeds the character cap (audit F4): the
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
      // pdf.js TRANSFERS the ArrayBuffer it is handed to its worker, which
      // detaches every view over it: after extraction the caller's `bytes`
      // read as 0 bytes (live smoke 2026-11-01: a stored 0-byte R2 object and
      // a file_hash of sha256("")). Extraction therefore runs on a COPY; the
      // caller's bytes stay alive for the hash gate and the R2 upload.
      const pdf = await withTimeout(
        getDocumentProxy(bytes.slice()),
        MAX_PARSE_MS,
        `PDF parse exceeded the ${MAX_PARSE_MS}ms budget`,
      );
      if (pdf.numPages > MAX_PDF_PAGES) {
        throw new Error(`PDF has ${pdf.numPages} pages, over the ${MAX_PDF_PAGES}-page cap`);
      }
      const { text, totalPages } = await withTimeout(
        extractPdfText(pdf, { mergePages: false }),
        MAX_PARSE_MS,
        `PDF text extraction exceeded the ${MAX_PARSE_MS}ms budget`,
      );
      const pageTexts = text.map((page) =>
        page.replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim(),
      );
      const merged = pageTexts.join("\n\n");
      if (!merged.trim()) throw new Error("PDF contains no extractable text");
      let offset = 0;
      const pdfPageStarts = pageTexts.map((page) => {
        const start = offset;
        offset += page.length + 2;
        return start;
      });
      return withCap({ text: merged, pages: totalPages, wordCount: countWords(merged), pdfPageStarts });
    }
    case "docx": {
      // Same parse budget as the PDF stages (audit run 1: a zip-amplified
      // DOCX drove unbounded memory growth in the shared process).
      const { value } = await withTimeout(
        mammoth.extractRawText({ buffer: Buffer.from(bytes) }),
        MAX_PARSE_MS,
        `DOCX parse exceeded the ${MAX_PARSE_MS}ms budget`,
      );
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

/**
 * The DOCX preview conversion (phase 9c, the one-extraction rule's second
 * consumer): mammoth.convertToHtml at upload, stored once in
 * library_documents.preview_html and rendered server-side on the view page.
 * The image handler embeds every image inline as a base64 data URI (the
 * plan's requirement — the preview must survive without the original file);
 * the HTML cap is enforced by the caller (LIBRARY_PREVIEW_HTML_MAX).
 *
 * Audit note (Task 6 #1): the view page renders this HTML with
 * dangerouslySetInnerHTML, which is only safe because mammoth's writer
 * ESCAPES document text — raw HTML inside a DOCX never becomes markup.
 * extract.guards.test.ts pins that property; do not swap the writer.
 */
export async function convertDocxToHtml(bytes: Uint8Array): Promise<string> {
  const { value } = await withTimeout(
    mammoth.convertToHtml(
      { buffer: Buffer.from(bytes) },
      {
        convertImage: mammoth.images.imgElement(async (image) => {
          const base64 = await image.read("base64");
          return { src: `data:${image.contentType};base64,${base64}` };
        }),
      },
    ),
    MAX_PARSE_MS,
    `DOCX HTML conversion exceeded the ${MAX_PARSE_MS}ms budget`,
  );
  return value;
}
