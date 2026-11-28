"use server";

import { revalidatePath } from "next/cache";

import { getDataProvider } from "@/lib/data-provider";
import { MAX_EXTRACT_CHARS, MAX_MATERIAL_TEXT } from "@/lib/constants";
import { MAX_MATERIAL_BYTES, countWords } from "@/lib/extract";
import { extractUploadText } from "@/lib/upload-parser";
import { PrivateStorageError } from "@/lib/private-storage";

const SUPPORTED_TYPES = new Set(["pdf", "docx", "txt"]);

export type MaterialActionError =
  | "unsupportedFile"
  | "fileTooLarge"
  | "storageLimit"
  | "storageReconciling"
  | "emptyText"
  | "parseFail"
  | "unknown";

export async function createMaterialAction(formData: FormData) {
  const courseId = String(formData.get("courseId") ?? "").trim();
  const text = String(formData.get("text") ?? "").slice(0, MAX_MATERIAL_TEXT);
  const file = formData.get("file");
  let name = String(formData.get("name") ?? "").trim().slice(0, 120);

  if (!courseId) {
    return { ok: false as const, error: "unknown" as const };
  }

  let type: "pdf" | "docx" | "txt" | "paste" = "paste";
  let bytes: Uint8Array | undefined;
  let sizeBytes = 0;
  let contentType: string | undefined;

  if (file instanceof File && file.size > 0) {
    const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (!SUPPORTED_TYPES.has(extension)) {
      return { ok: false as const, error: "unsupportedFile" as const };
    }
    if (file.size > MAX_MATERIAL_BYTES) {
      return { ok: false as const, error: "fileTooLarge" as const };
    }
    name = name || file.name.slice(0, 120);
    type = extension as "pdf" | "docx" | "txt";
    sizeBytes = file.size;
    contentType = file.type;
    bytes = new Uint8Array(await file.arrayBuffer());
  } else if (text.trim()) {
    name = name || text.trim().slice(0, 60);
  } else {
    return { ok: false as const, error: "emptyText" as const };
  }

  try {
    const provider = getDataProvider();
    if (type === "paste") {
      await provider.createMaterial({ courseId, name, type, sizeBytes, text, wordCount: countWords(text) });
    } else {
      await provider.getCourse(courseId);
      const extraction = await extractUploadText(type, bytes!).catch(() => null);
      if (!extraction) {
        // Parse failure still records the row (status "error") so the
        // user sees it in the list with a retry hint.
        await provider.createMaterial({
          courseId,
          name,
          type,
          sizeBytes,
          extractionError: "parseFail",
        });
        return { ok: false as const, error: "parseFail" as const };
      }
      await provider.createMaterial({
        courseId,
        name,
        type,
        sizeBytes,
        contentType,
        fileBytes: bytes,
        text: extraction.text.slice(0, MAX_EXTRACT_CHARS),
        pages: extraction.pages,
        pdfPageStarts: extraction.pdfPageStarts,
        wordCount: extraction.wordCount,
      });
    }
  } catch (error) {
    revalidatePath("/account");
    if (error instanceof PrivateStorageError) return { ok: false as const, error: error.reason };
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[createMaterialAction] material write failed: ${message}`);
    return { ok: false as const, error: "unknown" as const };
  }

  revalidatePath("/materials");
  revalidatePath("/account");
  revalidatePath(`/courses/${courseId}`);
  return { ok: true as const };
}
