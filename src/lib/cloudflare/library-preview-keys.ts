// Bump the version alongside a migration that requeues the affected previews.
export function libraryPdfPreviewKey(documentId: string, page: number): string {
  return `library-previews/pdf/v1/${encodeURIComponent(documentId)}/${page}.png`;
}
