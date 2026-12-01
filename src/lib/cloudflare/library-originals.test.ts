import { expect, it, vi } from "vitest";
import { D1Client } from "./d1-client";
import { discardLibraryOriginal, recoverLibraryOriginals } from "./library-originals";
import { createTestDb, sqliteTransport } from "./sqlite-testing";

it("fences expired unpublished originals and retries failed deletes without touching protected objects", async () => {
  const db = createTestDb();
  const client = new D1Client({ accountId: "a", databaseId: "d", apiToken: "t" }, sqliteTransport(db));
  db.exec(`insert into schools (id, name) values ('s', 'School');
    insert into subjects (id, name) values ('sub', 'Subject');
    insert into library_documents
      (id, user_id, school_id, subject_id, title, type, storage_path, file_hash, raw_text, word_count, status, created_at)
    values ('published', 'a', 's', 'sub', 'Published', 'pdf', 'library/published.pdf', 'hash', '', 0, 'published', '2026-11-28');`);
  const insert = db.prepare("insert into library_original_uploads values (?, ?, ?, ?, ?)");
  insert.run("failed", "a", "library/failed.pdf", "cleanup", 0);
  insert.run("orphan", "b", "library/orphan.pdf", "stored", 10);
  insert.run("pending", "b", "library/pending.pdf", "stored", 200_000);
  insert.run("unconfirmed", "b", "library/unconfirmed.pdf", "uploading", 0);
  insert.run("published", "a", "library/published.pdf", "stored", 0);

  let clock = 100;
  const onError = vi.fn();
  const remove = vi.fn<(key: string) => Promise<void>>().mockRejectedValueOnce(new Error("R2 unavailable"));
  await discardLibraryOriginal(client, remove, "orphan", "a", clock);
  expect(remove).not.toHaveBeenCalled();

  await recoverLibraryOriginals(client, remove, onError, () => clock);
  expect(remove.mock.calls).toEqual([["library/failed.pdf"], ["library/orphan.pdf"]]);
  expect(onError).toHaveBeenCalledTimes(1);
  const remaining = () => db.prepare("select document_id, state from library_original_uploads order by document_id").all();
  expect(remaining()).toEqual([
    { document_id: "failed", state: "cleanup" },
    { document_id: "pending", state: "stored" },
    { document_id: "published", state: "stored" },
    { document_id: "unconfirmed", state: "uploading" },
  ]);

  clock += 60_000;
  await recoverLibraryOriginals(client, remove, onError, () => clock);
  expect(remove.mock.calls.at(-1)).toEqual(["library/failed.pdf"]);
  expect(remaining()).toHaveLength(3);
});
