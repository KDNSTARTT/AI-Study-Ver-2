import { spawn } from "node:child_process";

import { MAX_MATERIAL_BYTES, MAX_PARSE_MS } from "./constants";
import { extractMaterialText, type ExtractedText } from "./extract";
import type { MaterialType } from "./types";

type ParseOperation = "pdf" | "docx" | "docx-html";

export type UploadParserRequest = { operation: ParseOperation; bytes: Uint8Array };
export type UploadParserReply =
  | { ok: true; value: ExtractedText | string | null }
  | { ok: false; reason: "noTextLayer" | "parseFail" };

const MAX_ACTIVE_PARSERS = 2;
const parserSlots = Symbol.for("ai-study.uploadParserSlots");
const processGlobal = globalThis as typeof globalThis & { [parserSlots]?: { active: number } };
const state = (processGlobal[parserSlots] ??= { active: 0 });

function runParser(request: UploadParserRequest): Promise<ExtractedText | string | null> {
  if (request.bytes.byteLength > MAX_MATERIAL_BYTES) {
    return Promise.reject(new Error("Upload exceeds the parser input limit"));
  }
  if (state.active >= MAX_ACTIVE_PARSERS) {
    return Promise.reject(new Error("Upload parser is busy"));
  }

  return new Promise((resolveResult, reject) => {
    const child = spawn(process.execPath, ["--max-old-space-size=192", "scripts/parse-upload.mts"], {
      cwd: process.cwd(),
      env: {
        NODE_ENV: "production",
        ...(process.platform === "win32" && { SystemRoot: process.env.SystemRoot }),
      },
      serialization: "advanced",
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      windowsHide: true,
    });
    state.active++;

    let reply: UploadParserReply | undefined;
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Upload parser exceeded its time budget"));
    }, MAX_PARSE_MS);
    child.once("message", (message: UploadParserReply) => { reply = message; });
    child.once("error", reject);
    child.once("close", (code) => {
      clearTimeout(timer);
      state.active--;
      if (code === 0 && reply?.ok) {
        resolveResult(reply.value);
      } else {
        const noText = reply?.ok === false && reply.reason === "noTextLayer";
        reject(new Error(noText ? "PDF contains no extractable text" : "Upload parsing failed"));
      }
    });
    child.send(request, (error) => {
      if (error) {
        child.kill("SIGKILL");
        reject(error);
      }
    });
  });
}

export async function extractUploadText(type: MaterialType, bytes: Uint8Array): Promise<ExtractedText> {
  if (type !== "pdf" && type !== "docx") return extractMaterialText(type, bytes);
  const result = await runParser({ operation: type, bytes });
  if (!result || typeof result === "string") throw new Error("Invalid parser text result");
  return result;
}

/** Null means the generated HTML exceeds the preview limit. */
export async function convertUploadDocxToHtml(bytes: Uint8Array): Promise<string | null> {
  const result = await runParser({ operation: "docx-html", bytes });
  if (result !== null && typeof result !== "string") throw new Error("Invalid parser HTML result");
  return result;
}
