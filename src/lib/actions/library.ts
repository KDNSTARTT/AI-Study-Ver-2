"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";

import { chatJSON } from "@/lib/ai/chat";
import { buildLibraryReviewMessages, prepareAnalysisInput } from "@/lib/ai/prompts";
import { libraryReviewSchema } from "@/lib/ai/schemas";
import { LIBRARY_MIN_WORDS, LIBRARY_PREVIEW_HTML_MAX } from "@/lib/constants";
import { signalLibraryPreviewRun } from "@/lib/cloudflare/library-preview-scheduler";
import { getDataProvider } from "@/lib/data-provider";
import { MAX_MATERIAL_BYTES } from "@/lib/extract";
import { convertUploadDocxToHtml, extractUploadText } from "@/lib/upload-parser";
import { loadLibraryDocumentPage, type LibraryDocumentPage } from "@/lib/library-browse";
import { LibraryDuplicateError } from "@/lib/library-wallet";
import type { LibraryDocumentCursor, LibraryDownloadResult } from "@/lib/types";

/** The action-level union: the provider's wallet outcomes plus the
 * missing-document case (the provider throws for it, the UI wants a result). */
export type LibraryDownloadActionResult =
  | LibraryDownloadResult
  | { ok: false; reason: "notFound" };

export type LibraryReportActionResult = { ok: true } | { ok: false; reason: "notFound" };

export type LibraryUploadError =
  | "missingCatalog"
  | "unsupportedFile"
  | "fileTooLarge"
  | "noTextLayer"
  | "parseFail"
  | "wordCountTooLow"
  | "duplicate"
  | "htmlTooLarge"
  | "aiFailed"
  | "unknown";

export type LibraryUploadActionResult =
  | { ok: true; id: string; xpAwarded: boolean; suggestedSubject: string }
  | { ok: false; error: LibraryUploadError }
  | { ok: false; error: "aiRejected"; aiReason: string; suggestedSubject: string };

const SUPPORTED_LIBRARY_TYPES = new Set(["pdf", "docx", "txt"]);
const browseId = z.string().min(1).max(200);
const browsePageInput = z.object({
  schoolId: browseId,
  subjectId: browseId.optional(),
  cursor: z.object({
    id: browseId,
    createdAt: z.string().max(40).refine((value) => Number.isFinite(Date.parse(value))),
  }),
});

export async function loadMoreLibraryDocumentsAction(
  schoolId: string,
  subjectId: string | undefined,
  cursor: LibraryDocumentCursor,
): Promise<LibraryDocumentPage | null> {
  const parsed = browsePageInput.safeParse({ schoolId, subjectId, cursor });
  if (!parsed.success) return null;
  try {
    const filters = parsed.data;
    return await loadLibraryDocumentPage(getDataProvider(), filters.schoolId, filters.subjectId, filters.cursor);
  } catch {
    return null;
  }
}

/**
 * Content types derived from the extension, server-side (Task 7 audit #4):
 * the browser's file.type can be empty (then the provider would store
 * application/octet-stream, and the PDF preview iframe would offer a
 * download instead of rendering). The extension is the source of truth.
 */
const LIBRARY_CONTENT_TYPES: Record<"pdf" | "docx" | "txt", string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
};

export async function downloadLibraryDocumentAction(
  documentId: string,
): Promise<LibraryDownloadActionResult> {
  try {
    const result = await getDataProvider().downloadLibraryDocument(documentId);
    // A spend moves the shared downloads_count on the browse list and the
    // document page; revalidation keeps both honest.
    revalidatePath("/library");
    revalidatePath(`/library/${documentId}`);
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[downloadLibraryDocumentAction] download failed: ${message}`);
    return { ok: false, reason: "notFound" };
  }
}

export async function reportLibraryDocumentAction(
  documentId: string,
): Promise<LibraryReportActionResult> {
  try {
    await getDataProvider().reportLibraryDocument(documentId);
    return { ok: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[reportLibraryDocumentAction] report failed: ${message}`);
    return { ok: false, reason: "notFound" };
  }
}

/**
 * The two-layer gate (phase 9c Task 7): deterministic checks first (type/size
 * allowlist, extraction, the 50-word floor, byte-hash duplicate, the DOCX
 * preview cap), then the AI text-level quality review through the gateway.
 * Nothing is stored unless the AI accepts; the provider call then owns the
 * row, the R2 upload (with rollback) and the capped XP award.
 */
export async function uploadLibraryDocumentAction(
  formData: FormData,
): Promise<LibraryUploadActionResult> {
  const schoolId = String(formData.get("schoolId") ?? "").trim();
  const subjectId = String(formData.get("subjectId") ?? "").trim();
  const courseCode = String(formData.get("courseCode") ?? "")
    .trim()
    .slice(0, 30);
  const file = formData.get("file");

  if (!schoolId || !subjectId) {
    return { ok: false, error: "missingCatalog" };
  }
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: "unsupportedFile" };
  }
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!SUPPORTED_LIBRARY_TYPES.has(extension)) {
    return { ok: false, error: "unsupportedFile" };
  }
  if (file.size > MAX_MATERIAL_BYTES) {
    return { ok: false, error: "fileTooLarge" };
  }

  const type = extension as "pdf" | "docx" | "txt";
  const bytes = new Uint8Array(await file.arrayBuffer());
  const fileHash = createHash("sha256").update(bytes).digest("hex");
  const provider = getDataProvider();
  try {
    // D1 resolves the session before looking up the hash.
    if (await provider.findLibraryDocumentByHash(fileHash)) {
      return { ok: false, error: "duplicate" };
    }
  } catch {
    return { ok: false, error: "unknown" };
  }

  // The one extraction: consumed by the word gate, the AI review and the
  // future full-text groundwork alike. A scanned-only PDF surfaces here.
  let extraction: Awaited<ReturnType<typeof extractUploadText>>;
  try {
    extraction = await extractUploadText(type, bytes);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("no extractable text")) {
      return { ok: false, error: "noTextLayer" };
    }
    console.error(`[uploadLibraryDocumentAction] extraction failed: ${message}`);
    return { ok: false, error: "parseFail" };
  }
  if (extraction.wordCount < LIBRARY_MIN_WORDS) {
    return { ok: false, error: "wordCountTooLow" };
  }

  // DOCX preview: the upload-time HTML conversion (base64 images), capped so
  // every library doc stays previewable and every D1 row sane.
  let previewHtml: string | undefined;
  if (type === "docx") {
    const html = await convertUploadDocxToHtml(bytes).catch(() => "");
    if (html === null || html.length > LIBRARY_PREVIEW_HTML_MAX) {
      return { ok: false, error: "htmlTooLarge" };
    }
    if (!html) {
      console.error("[uploadLibraryDocumentAction] docx html conversion failed");
      return { ok: false, error: "parseFail" };
    }
    previewHtml = html;
  }

  // Layer 2: the AI text-level quality review. A gateway failure fails soft
  // (aiFailed, retry hint) — never a half-stored row.
  let review: { verdict: "accept" | "reject"; reason: string; suggestedTitle: string; suggestedSubject: string };
  try {
    review = await chatJSON({
      ...buildLibraryReviewMessages(prepareAnalysisInput(extraction.text)),
      schema: libraryReviewSchema,
      fast: true,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[uploadLibraryDocumentAction] ai review failed: ${message}`);
    return { ok: false, error: "aiFailed" };
  }
  if (review.verdict === "reject") {
    return { ok: false, error: "aiRejected", aiReason: review.reason, suggestedSubject: review.suggestedSubject };
  }

  // The AI's suggestedSubject is a prefill hint; the user's confirmed catalog
  // selection is what stores (catalog discipline). The AI's suggestedTitle
  // names the row (the dialog collects no title).
  try {
    const stored = await provider.createLibraryDocument({
      schoolId,
      subjectId,
      courseCode: courseCode || undefined,
      title: review.suggestedTitle,
      type,
      fileBytes: bytes,
      contentType: LIBRARY_CONTENT_TYPES[type],
      fileHash,
      rawText: extraction.text,
      previewHtml,
      wordCount: extraction.wordCount,
    });
    revalidatePath("/library");
    // Phase 11 Task 2: the publication batch above also queued the preview
    // job; signal the background renderer as soon as the response is sent.
    // The periodic recovery run covers a missed signal.
    if (type === "pdf" && process.env.NODE_ENV === "development") {
      after(() => signalLibraryPreviewRun());
    }
    return { ok: true, id: stored.id, xpAwarded: stored.xpAwarded, suggestedSubject: review.suggestedSubject };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof LibraryDuplicateError) return { ok: false, error: "duplicate" };
    console.error(`[uploadLibraryDocumentAction] library write failed: ${message}`);
    return { ok: false, error: "unknown" };
  }
}
