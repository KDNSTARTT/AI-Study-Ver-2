import { createCanvas } from "@napi-rs/canvas";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import type { LibraryPdfRenderer } from "./library-pdf-jobs";

const MAX_EDGE = 1_600;
const MAX_DECODED_IMAGE_PIXELS = 16_000_000;

export async function openLibraryPdf(bytes: Uint8Array): Promise<LibraryPdfRenderer> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const require = createRequire(import.meta.url);
  // PDF.js requires '/' even when Node's filesystem path uses '\\'.
  const assets = dirname(require.resolve("pdfjs-dist/package.json")).replaceAll("\\", "/");
  const task = getDocument({
    data: bytes,
    useSystemFonts: true,
    disableFontFace: true,
    enableXfa: false,
    maxImageSize: MAX_DECODED_IMAGE_PIXELS,
    canvasMaxAreaInBytes: MAX_DECODED_IMAGE_PIXELS * 4,
    cMapUrl: `${assets}/cmaps/`,
    standardFontDataUrl: `${assets}/standard_fonts/`,
    wasmUrl: `${assets}/wasm/`,
    useWorkerFetch: false,
  });
  const pdf = await task.promise.catch(async (error: unknown) => {
    await task.destroy();
    throw error;
  });

  return {
    pageCount: pdf.numPages,
    async renderPage(number) {
      const page = await pdf.getPage(number);
      try {
        const original = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: MAX_EDGE / Math.max(original.width, original.height) });
        const canvas = createCanvas(
          Math.max(1, Math.min(MAX_EDGE, Math.ceil(viewport.width))),
          Math.max(1, Math.min(MAX_EDGE, Math.ceil(viewport.height))),
        );
        // PDF.js accepts the Node canvas context that its own NodeCanvasFactory uses.
        await page.render({
          canvas: null,
          canvasContext: canvas.getContext("2d") as unknown as CanvasRenderingContext2D,
          viewport,
        }).promise;
        return await canvas.encode("png");
      } finally {
        page.cleanup();
      }
    },
    close: () => task.destroy(),
  };
}
