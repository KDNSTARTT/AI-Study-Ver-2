import { LIBRARY_PREVIEW_HTML_MAX, MAX_MATERIAL_BYTES } from "../src/lib/constants.ts";
import { convertDocxToHtml, extractMaterialText } from "../src/lib/extract.ts";
import type { UploadParserReply, UploadParserRequest } from "../src/lib/upload-parser";

async function parse({ operation, bytes }: UploadParserRequest): Promise<UploadParserReply> {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength > MAX_MATERIAL_BYTES) {
    return { ok: false, reason: "parseFail" };
  }
  try {
    if (operation === "docx-html") {
      const html = await convertDocxToHtml(bytes);
      return { ok: true, value: html.length <= LIBRARY_PREVIEW_HTML_MAX ? html : null };
    }
    if (operation === "pdf" || operation === "docx") {
      return { ok: true, value: await extractMaterialText(operation, bytes) };
    }
  } catch (error) {
    if (operation === "pdf" && error instanceof Error && error.message === "PDF contains no extractable text") {
      return { ok: false, reason: "noTextLayer" };
    }
  }
  return { ok: false, reason: "parseFail" };
}

if (!process.send) process.exit(1);
process.once("message", async (request: UploadParserRequest) => {
  const reply = await parse(request);
  process.send?.(reply, (error) => {
    if (error) process.exitCode = 1;
    process.disconnect?.();
  });
});
