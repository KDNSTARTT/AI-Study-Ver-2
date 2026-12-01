import { d1Env, r2Env } from "../src/lib/cloudflare/config";
import { D1Client } from "../src/lib/cloudflare/d1-client";
import { recoverLibraryOriginals } from "../src/lib/cloudflare/library-originals";
import { runLibraryPdfJobs } from "../src/lib/cloudflare/library-pdf-jobs";
import { openLibraryPdf } from "../src/lib/cloudflare/library-pdf-renderer.mjs";
import { R2Client } from "../src/lib/cloudflare/r2-client";

const database = d1Env();
const bucket = r2Env();
if (!database || !bucket) throw new Error("Configure D1 and R2 before running the library PDF renderer");

const r2 = new R2Client(bucket);
const client = new D1Client(database);
const limit = setTimeout(() => {
  console.error("Library PDF render run exceeded its time budget");
  process.exit(1);
}, 75_000).unref();

try {
  await runLibraryPdfJobs({
    client,
    async getOriginal(key) {
      const response = await r2.get(key);
      if (!response) throw new Error("The library PDF original is missing");
      return new Uint8Array(await response.arrayBuffer());
    },
    putPage: (key, bytes) => r2.put(key, bytes, "image/png"),
    openPdf: openLibraryPdf,
    onError(documentId, error) {
      console.error(`Library PDF render failed for ${documentId}`, error);
      process.exitCode = 1;
    },
  });
  await recoverLibraryOriginals(client, (key) => r2.delete(key), (error) => {
    console.error("Library original cleanup failed", error);
    process.exitCode = 1;
  });
} finally {
  clearTimeout(limit);
}
