import { describe, expect, it } from "vitest";
import { docxExcerpt, textExcerpt } from "./library-excerpt";

describe("library excerpts", () => {
  const prefix = "🧪".repeat(5_995);
  const marker = "SECRET MARKER";

  it("keeps intact Unicode code points from the beginning of TXT", () => {
    const text = textExcerpt(prefix + " Việt" + marker);
    expect(text).toBe(prefix + " Việt");
    expect([...text]).toHaveLength(6_000);
    expect(Buffer.byteLength(JSON.stringify(text))).toBeLessThanOrEqual(65_536);
  });

  it("closes nested DOCX markup and removes active content and attributes", () => {
    const html = docxExcerpt(
      '<script>unsafe</script><p onclick="unsafe()"><em><strong>'
      + prefix + ' Việt' + marker + '</strong></em><img src="https://example.test/pixel"></p>',
      "",
    );
    expect(html).toBe("<p><em><strong>" + prefix + " Việt</strong></em></p>");
    expect(Buffer.byteLength(html)).toBeLessThanOrEqual(65_536);
  });

  it("uses escaped excerpt text when formatting exceeds the byte cap", () => {
    const html = docxExcerpt(`<p>${"<strong><em>&lt;</em></strong>".repeat(6_000)}</p>`, "");
    expect(html).toContain("&lt;");
    expect(html).not.toContain("<strong>");
    expect((html.match(/&lt;/g) ?? [])).toHaveLength(6_000);
    expect(Buffer.byteLength(html)).toBeLessThanOrEqual(65_536);
  });

  it("falls back to raw text for legacy DOCX without HTML", () => {
    expect(docxExcerpt(null, "<legacy>")).toContain("&lt;legacy&gt;");
  });
});
