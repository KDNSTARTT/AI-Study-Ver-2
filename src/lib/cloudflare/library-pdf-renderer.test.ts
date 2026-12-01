import { expect, it } from "vitest";
import { openLibraryPdf } from "./library-pdf-renderer.mjs";

function samplePdf(pageCount: number): Uint8Array {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${pageCount} /Kids [${Array.from({ length: pageCount },
      (_, i) => `${3 + i * 2} 0 R`).join(" ")}] >>`,
  ];
  for (let i = 0; i < pageCount; i++) {
    const stream = `${i / pageCount} 0 0 rg\n10 10 100 100 re f\n`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${4 + i * 2} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
  }
  let pdf = "%PDF-1.4\n";
  const offsets = ["0000000000 65535 f \n"];
  objects.forEach((object, index) => {
    offsets.push(`${String(pdf.length).padStart(10, "0")} 00000 n \n`);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  return new TextEncoder().encode(pdf + `xref\n0 ${offsets.length}\n${offsets.join("")}trailer\n`
    + `<< /Root 1 0 R /Size ${offsets.length} >>\nstartxref\n${pdf.length}\n%%EOF\n`);
}

it("renders different bounded PNGs for the first, middle and last pages of a long PDF", async () => {
  const pdf = await openLibraryPdf(samplePdf(35));
  try {
    expect(pdf.pageCount).toBe(35);
    const images = [];
    for (const page of [1, 17, 35]) {
      const image = Buffer.from(await pdf.renderPage(page));
      expect(image.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      expect(image.readUInt32BE(16)).toBeGreaterThan(0);
      expect(image.readUInt32BE(20)).toBeGreaterThan(0);
      expect(image.readUInt32BE(16) * image.readUInt32BE(20)).toBeLessThanOrEqual(1_600 ** 2);
      images.push(image.toString("base64"));
    }
    expect(new Set(images).size).toBe(3);
  } finally {
    await pdf.close();
  }
});
