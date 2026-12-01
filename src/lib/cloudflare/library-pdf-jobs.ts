import { randomUUID } from "node:crypto";
import { LIBRARY_PDF_PREVIEW_MAX_PAGES } from "../constants";
import type { D1Client } from "./d1-client";
import { libraryPdfPreviewKey } from "./library-preview-keys";

const RUN_MS = 60_000;
const LEASE_MS = 120_000;

export interface LibraryPdfRenderer {
  pageCount: number;
  renderPage(page: number): Promise<Uint8Array>;
  close(): Promise<void>;
}

interface Dependencies {
  client: D1Client;
  getOriginal(key: string): Promise<Uint8Array>;
  putPage(key: string, bytes: Uint8Array): Promise<void>;
  openPdf(bytes: Uint8Array): Promise<LibraryPdfRenderer>;
  now?(): number;
  onError?(documentId: string, error: unknown): void;
}

interface Job {
  document_id: string;
  page_count: number | null;
  next_page: number;
  failures: number;
  storage_path: string;
}

const PUBLISHED = `exists (
  select 1 from library_documents d
  where d.id = library_pdf_previews.document_id and d.type = 'pdf' and d.status = 'published'
)`;

export async function runLibraryPdfJobs(deps: Dependencies): Promise<void> {
  const now = deps.now ?? Date.now;
  const deadline = now() + RUN_MS;
  while (now() < deadline) {
    const current = now();
    const lease = randomUUID();
    const [job] = await deps.client.query<Job>(
      `update library_pdf_previews set lease_token = ?, lease_until = ?
       where document_id = (
         select document_id from library_pdf_previews
         where (page_count is null or next_page <= page_count)
           and next_page <= ${LIBRARY_PDF_PREVIEW_MAX_PAGES}
           and retry_at <= ? and lease_until <= ? and ${PUBLISHED}
         order by retry_at, document_id limit 1
       )
       returning document_id, page_count, next_page, failures,
         (select storage_path from library_documents where id = document_id) as storage_path`,
      [lease, current + LEASE_MS, current, current],
    );
    if (!job) break;

    let pdf: LibraryPdfRenderer | undefined;
    let nextPage = job.next_page;
    let failures = job.failures;
    try {
      pdf = await deps.openPdf(await deps.getOriginal(job.storage_path));
      if (!Number.isSafeInteger(pdf.pageCount) || pdf.pageCount < 1
        || (job.page_count !== null && job.page_count !== pdf.pageCount)) {
        throw new Error("Invalid or changed PDF page count");
      }
      const previewCount = Math.min(pdf.pageCount, LIBRARY_PDF_PREVIEW_MAX_PAGES);
      while (nextPage <= previewCount && now() < deadline) {
        const bytes = await pdf.renderPage(nextPage);
        await deps.putPage(libraryPdfPreviewKey(job.document_id, nextPage), bytes);
        const checkpointTime = now();
        const [updated] = await deps.client.query<{ next_page: number }>(
          `update library_pdf_previews set page_count = ?, next_page = ?, failures = 0, lease_until = ?
           where document_id = ? and lease_token = ? and lease_until > ? and next_page = ? and ${PUBLISHED}
           returning next_page`,
          [pdf.pageCount, nextPage + 1, checkpointTime + LEASE_MS, job.document_id, lease, checkpointTime, nextPage],
        );
        if (!updated) break;
        nextPage = updated.next_page;
        failures = 0;
      }
    } catch (error) {
      failures += 1;
      deps.onError?.(job.document_id, error);
    } finally {
      const retryDelay = failures ? Math.min(3_600_000, 60_000 * 2 ** (failures - 1)) : 0;
      await deps.client.query(
        `update library_pdf_previews set lease_token = null, lease_until = 0, retry_at = ?, failures = ?
         where document_id = ? and lease_token = ?`,
        [now() + retryDelay, failures, job.document_id, lease],
      ).finally(() => pdf?.close());
    }
  }
}
