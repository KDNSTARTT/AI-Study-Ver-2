import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { D1Client } from "./d1-client";
import { runLibraryPdfJobs } from "./library-pdf-jobs";
import { createTestDb, sqliteTransport } from "./sqlite-testing";

const migration = readFileSync("cloudflare/d1/upgrade-phase10-task11.sql", "utf8");
const schema = readFileSync("cloudflare/d1/schema.sql", "utf8");

describe("library PDF rendering", () => {
  let db: ReturnType<typeof createTestDb>;
  let client: D1Client;
  let clock: number;
  const bytes = new Uint8Array([1, 2, 3]);

  function seed(id: string, type: string, status = "published") {
    db.prepare(`insert into library_documents
      (id,user_id,school_id,subject_id,title,type,storage_path,file_hash,raw_text,word_count,status,created_at)
      values (?, 'u', 's', 'sub', ?, ?, ?, ?, '', 0, ?, '2026-10-01')`
    ).run(id, id, type, `library/${id}.${type}`, id, status);
  }

  beforeEach(() => {
    // Start from the previous shape to exercise the migration with legacy rows.
    db = createTestDb(schema.replace(/-- begin library PDF previews[\s\S]*?-- end library PDF previews/, ""));
    db.exec("insert into schools (id,name) values ('s','School'); insert into subjects values ('sub','Subject')");
    seed("legacy", "pdf");
    seed("removed", "pdf", "removed");
    seed("txt", "txt");
    db.exec(migration);
    clock = Date.parse("2026-11-28T00:00:00Z");
    client = new D1Client({ accountId: "test", databaseId: "test", apiToken: "test" }, sqliteTransport(db));
  });

  function fixture() {
    const renderPage = vi.fn(async (page: number) => new Uint8Array([page]));
    const openPdf = vi.fn(async () => ({ pageCount: 35, renderPage, close: async () => {} }));
    const getOriginal = vi.fn(async () => bytes);
    const putPage = vi.fn<(key: string, bytes: Uint8Array) => Promise<void>>(async () => {});
    return { client, now: () => clock, getOriginal, putPage, openPdf, renderPage };
  }

  it("backfills only published PDFs and writes only the first 20 pages", async () => {
    expect(db.prepare("select document_id from library_pdf_previews").all()).toEqual([{ document_id: "legacy" }]);
    const deps = fixture();
    await runLibraryPdfJobs(deps);
    expect(deps.getOriginal).toHaveBeenCalledWith("library/legacy.pdf");
    expect(deps.putPage.mock.calls.map(([key]) => key)).toEqual(
      Array.from({ length: 20 }, (_, i) => `library-previews/pdf/v1/legacy/${i + 1}.png`)
    );
    expect(db.prepare("select page_count, next_page from library_pdf_previews").get())
      .toEqual({ page_count: 35, next_page: 21 });
    await runLibraryPdfJobs(deps);
    expect(deps.getOriginal).toHaveBeenCalledTimes(1);
  });

  it("checkpoints a page that finishes after 60 seconds without starting another", async () => {
    const deps = fixture();
    deps.renderPage.mockImplementationOnce(async (page) => {
      clock += 61_000;
      return new Uint8Array([page]);
    });
    await runLibraryPdfJobs(deps);
    expect(deps.renderPage.mock.calls).toEqual([[1]]);
    expect(deps.putPage).toHaveBeenCalledWith("library-previews/pdf/v1/legacy/1.png", new Uint8Array([1]));
    expect(db.prepare("select next_page from library_pdf_previews").get()).toEqual({ next_page: 2 });
    await runLibraryPdfJobs(deps);
    expect(deps.renderPage.mock.calls.at(-1)).toEqual([20]);
  });

  it("stops at the original page count for a PDF shorter than 20 pages", async () => {
    const deps = fixture();
    deps.openPdf.mockResolvedValue({ pageCount: 2, renderPage: deps.renderPage, close: async () => {} });
    await runLibraryPdfJobs(deps);
    expect(deps.renderPage.mock.calls).toEqual([[1], [2]]);
    expect(db.prepare("select page_count, next_page from library_pdf_previews").get())
      .toEqual({ page_count: 2, next_page: 3 });
  });

  it("replays an uncommitted page after a process stops after writing it", async () => {
    const deps = fixture();
    // Simulate a killed process: R2 wrote page 3 but no D1 update or error handler ran.
    db.prepare(`update library_pdf_previews set page_count=35, next_page=3,
      lease_token='stopped', lease_until=? where document_id='legacy'`).run(clock + 1000);
    const stoppedKeys = new Set(["library-previews/pdf/v1/legacy/1.png", "library-previews/pdf/v1/legacy/2.png",
      "library-previews/pdf/v1/legacy/3.png"]);
    deps.putPage.mockImplementation(async (key) => { stoppedKeys.add(key); });
    await runLibraryPdfJobs(deps);
    expect(deps.getOriginal).not.toHaveBeenCalled();
    clock += 1001;
    await runLibraryPdfJobs(deps);
    expect(deps.renderPage.mock.calls.map(([page]) => page)).toEqual(Array.from({ length: 18 }, (_, i) => i + 3));
    expect(stoppedKeys.size).toBe(20);
    expect(db.prepare("select next_page from library_pdf_previews").get()).toEqual({ next_page: 21 });
  });

  it("lets a concurrent run skip the live lease and stops checkpointing after removal", async () => {
    const deps = fixture();
    deps.putPage.mockImplementationOnce(async () => {
      await runLibraryPdfJobs(deps);
      db.prepare("update library_documents set status='removed' where id='legacy'").run();
    });
    await runLibraryPdfJobs(deps);
    expect(deps.getOriginal).toHaveBeenCalledTimes(1);
    expect(deps.putPage).toHaveBeenCalledTimes(1);
    expect(db.prepare("select next_page from library_pdf_previews").get()).toEqual({ next_page: 1 });
  });

  it("backs a failing job off so the next document can render", async () => {
    seed("next", "pdf");
    db.prepare("insert into library_pdf_previews (document_id) values ('next')").run();
    const deps = fixture();
    deps.getOriginal.mockRejectedValueOnce(new Error("object unavailable"));
    const onError = vi.fn();
    await runLibraryPdfJobs({ ...deps, onError });
    expect(onError).toHaveBeenCalledTimes(1);
    expect(db.prepare("select document_id, next_page from library_pdf_previews order by document_id").all())
      .toEqual([{ document_id: "legacy", next_page: 1 }, { document_id: "next", next_page: 21 }]);
  });
});
