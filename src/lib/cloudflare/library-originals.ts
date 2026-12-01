import type { D1Client } from "./d1-client";

export const LIBRARY_PUBLICATION_WINDOW_MS = 15 * 60_000;
const RETRY_MS = 60_000;
const UNREFERENCED = `not exists (
  select 1 from library_documents d where d.storage_path = library_original_uploads.storage_path
)`;

type DeleteOriginal = (key: string) => Promise<void>;

async function deleteClaimedOriginal(client: D1Client, deleteOriginal: DeleteOriginal, key: string) {
  await deleteOriginal(key);
  await client.query("delete from library_original_uploads where storage_path = ? and state = 'cleanup'", [key]);
}

/** Fence a late publication before deleting a confirmed R2 upload. */
export async function discardLibraryOriginal(
  client: D1Client,
  deleteOriginal: DeleteOriginal,
  documentId: string,
  userId: string,
  now: number,
): Promise<void> {
  const [claimed] = await client.query<{ storage_path: string }>(
    `update library_original_uploads set state = 'cleanup', retry_at = ?
     where document_id = ? and user_id = ? and state = 'stored' and ${UNREFERENCED}
     returning storage_path`,
    [now + RETRY_MS, documentId, userId],
  );
  if (claimed) await deleteClaimedOriginal(client, deleteOriginal, claimed.storage_path);
}

/** Recover interrupted publications and failed deletes in bounded batches. */
export async function recoverLibraryOriginals(
  client: D1Client,
  deleteOriginal: DeleteOriginal,
  onError: (error: unknown) => void,
  now = Date.now,
): Promise<void> {
  for (let i = 0; i < 3; i++) {
    const time = now();
    const [claimed] = await client.query<{ storage_path: string }>(
      `update library_original_uploads set state = 'cleanup', retry_at = ?
       where document_id = (
         select document_id from library_original_uploads
         where state in ('stored', 'cleanup') and retry_at <= ? and ${UNREFERENCED}
         order by retry_at, document_id limit 1
       )
       returning storage_path`,
      [time + RETRY_MS, time],
    );
    if (!claimed) break;
    try {
      await deleteClaimedOriginal(client, deleteOriginal, claimed.storage_path);
    } catch (error) {
      onError(error);
    }
  }
}
