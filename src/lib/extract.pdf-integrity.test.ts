// The pdf.js transfer hazard, pinned against the REAL unpdf (the guards suite
// mocks it): getDocumentProxy hands the ArrayBuffer to the pdf.js worker,
// which TRANSFERS it — every view the caller holds detaches and reads as 0
// bytes. The live smoke caught the consequences (a stored 0-byte R2 object
// and a file_hash of sha256("")); extractMaterialText must therefore copy
// before parsing. jszip builds the docx fixture; this builds a minimal PDF.
import { describe, expect, it } from "vitest";

import { extractMaterialText } from "./extract";
import { extractUploadText } from "./upload-parser";

/** A minimal PDF with a real text layer (ASCII only). */
function minimalPdf(...pages: string[]): Uint8Array {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, index) => `${4 + index * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ...pages.flatMap((text, index) => {
      const content = text.split("\n")
        .map((line, i) => `BT /F1 12 Tf 50 ${760 - i * 22} Td (${line}) Tj ET`)
        .join("\n");
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${5 + index * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
        `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
      ];
    }),
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });

  const xrefStart = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
  return new TextEncoder().encode(pdf);
}

const STUDY_LINES = [
  "On tap Chuoi so va hoi tu",
  "Dinh nghia: cho day so un, chuoi so la tong un tu 1 den vo han.",
  "Dieu kien can: neu chuoi hoi tu thi un tien ve 0 khi n tien den vo cuc.",
  "Chuoi hinh hoc voi cong boi q hoi tu khi |q| < 1, tong bang u1/(1-q).",
  "Tieu chuan ti so dAlembert: lim u(n+1)/un < 1 thi hoi tu, > 1 thi phan ky.",
];

describe("extractMaterialText pdf branch (real unpdf): the caller's bytes survive", () => {
  it("extracts an ordinary PDF through the upload child without detaching the original", async () => {
    const bytes = minimalPdf("First page", "", "Third page");
    const snapshot = bytes.slice();
    await expect(extractUploadText("pdf", bytes)).resolves.toMatchObject({
      pages: 3, pdfPageStarts: [0, 12, 14],
    });
    expect(bytes).toEqual(snapshot);
  }, 20_000);
  it("does not detach the caller's buffer when pdf.js transfers its copy", async () => {
    const bytes = minimalPdf(STUDY_LINES.join("\n"));
    const snapshot = bytes.slice();

    const extracted = await extractMaterialText("pdf", bytes);

    // The extraction really saw the content...
    expect(extracted.wordCount).toBeGreaterThan(20);
    // ...and the caller's view still holds every original byte (the hash gate
    // and the R2 upload read it AFTER extraction).
    expect(bytes.byteLength).toBe(snapshot.byteLength);
    expect(Buffer.from(bytes).equals(Buffer.from(snapshot))).toBe(true);
  });

  it("keeps physical page offsets even when an intermediate page is blank", async () => {
    const extracted = await extractMaterialText("pdf", minimalPdf("First page", "", "Third page"));
    expect(extracted.pages).toBe(3);
    expect(extracted.pdfPageStarts).toEqual([0, 12, 14]);
    expect(extracted.text.slice(extracted.pdfPageStarts?.[2])).toBe("Third page");
  });
});
