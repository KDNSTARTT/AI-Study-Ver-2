import type { DataProvider } from "./data-provider";
import type { LibraryDocumentCard, LibraryDocumentCursor } from "./types";

const PAGE_SIZE = 12;

export type LibraryBrowseParams = { school?: string | string[]; subject?: string | string[] };

export interface LibraryDocumentPage {
  documents: LibraryDocumentCard[];
  nextCursor: LibraryDocumentCursor | null;
}

export function libraryHref(schoolId?: string, subjectId?: string, documentId?: string): string {
  const path = documentId ? `/library/${encodeURIComponent(documentId)}` : "/library";
  if (!schoolId) return path;
  const params = new URLSearchParams({ school: schoolId });
  if (subjectId) params.set("subject", subjectId);
  return `${path}?${params}`;
}

export function normalizeCatalogSearch(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\u0111/g, "d");
}

export async function loadLibraryDocumentPage(
  provider: Pick<DataProvider, "getLibraryDocuments">,
  schoolId: string,
  subjectId?: string,
  cursor?: LibraryDocumentCursor,
): Promise<LibraryDocumentPage> {
  const rows = await provider.getLibraryDocuments({ schoolId, subjectId }, {
    limit: PAGE_SIZE + 1,
    ...(cursor && { cursor }),
  });
  const documents = rows.slice(0, PAGE_SIZE);
  const end = documents.at(-1);
  return {
    documents,
    nextCursor: rows.length > PAGE_SIZE && end ? { createdAt: end.createdAt, id: end.id } : null,
  };
}
