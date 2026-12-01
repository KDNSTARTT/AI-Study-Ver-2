// The DOCX preview conversion against the REAL mammoth (the guards suite
// mocks it): these tests pin the two properties the phase 9c preview leans on
// — document text is always escaped (no raw HTML passthrough into the
// dangerouslySetInnerHTML sink, Task 6 audit note #1) and images embed as
// base64 data URIs. A minimal but real DOCX zip is assembled per test.
import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { convertUploadDocxToHtml, extractUploadText } from "./upload-parser";

import { convertDocxToHtml } from "./extract";

const CONTENT_TYPES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Default Extension="png" ContentType="image/png"/>' +
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
  "</Types>";

const RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
  "</Relationships>";

function documentXml(body: string): string {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    `<w:body>${body}</w:body></w:document>`
  );
}

function paragraph(text: string): string {
  // The text is XML-escaped on the way IN (a DOCX stores literal characters);
  // the pin is what mammoth does with those characters on the way OUT.
  const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<w:p><w:r><w:t xml:space="preserve">${escaped}</w:t></w:r></w:p>`;
}

const IMAGE_REL =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rIdImg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image.png"/>' +
  "</Relationships>";

/** 1x1 transparent PNG (the smallest valid image bytes). */
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

async function buildDocx(body: string, withImage: boolean): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", CONTENT_TYPES);
  zip.file("_rels/.rels", RELS);
  zip.file("word/document.xml", documentXml(body));
  if (withImage) {
    zip.file("word/_rels/document.xml.rels", IMAGE_REL);
    zip.file("word/media/image.png", TINY_PNG);
  }
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

describe("convertDocxToHtml (phase 9c preview)", () => {
  it("extracts text and HTML from an ordinary DOCX through the upload child process", async () => {
    const bytes = await buildDocx(paragraph("Chuỗi số và hội tụ"), false);
    await expect(extractUploadText("docx", bytes)).resolves.toMatchObject({ text: "Chuỗi số và hội tụ" });
    await expect(convertUploadDocxToHtml(bytes)).resolves.toContain("<p>Chuỗi số và hội tụ</p>");
  }, 20_000);
  it("escapes HTML-looking document text: no raw tag survives into the preview", async () => {
    const bytes = await buildDocx(paragraph('<script>alert(1)</script> và <img src=x onerror=alert(2)>'), false);

    const html = await convertDocxToHtml(bytes);

    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("alert(1)");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img src=x");
  });

  it("embeds images inline as base64 data URIs", async () => {
    // A complete (minimal) inline drawing: mammoth skips drawings without the
    // required extent/docPr/blipFill/spPr children.
    const imageRun =
      '<w:p><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">' +
      '<wp:extent cx="9525" cy="9525"/><wp:docPr id="1" name="Picture 1"/>' +
      '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
      '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
      '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
      '<pic:nvPicPr><pic:cNvPr id="1" name="image.png"/><pic:cNvPicPr/></pic:nvPicPr>' +
      '<pic:blipFill><a:blip r:embed="rIdImg" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/>' +
      "<a:stretch><a:fillRect/></a:stretch></pic:blipFill>" +
      '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="9525" cy="9525"/></a:xfrm>' +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>' +
      "</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>";
    const bytes = await buildDocx(paragraph("trước ảnh") + imageRun + paragraph("sau ảnh"), true);

    const html = await convertDocxToHtml(bytes);

    const match = html.match(/<img src="data:image\/png;base64,([A-Za-z0-9+/=]+)"/);
    expect(match).not.toBeNull();
    // The embedded base64 decodes back to the exact original PNG bytes.
    expect(Buffer.from(match![1], "base64")).toEqual(TINY_PNG);
  });

  it("keeps ordinary prose and structure through the conversion", async () => {
    const bytes = await buildDocx(
      "<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Chương 3</w:t></w:r></w:p>" + paragraph("Chuỗi số và hội tụ"),
      false,
    );

    const html = await convertDocxToHtml(bytes);

    expect(html).toContain("Chương 3");
    expect(html).toContain("Chuỗi số và hội tụ");
  });
});
