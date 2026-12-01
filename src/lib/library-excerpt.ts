import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";

const MAX_CHARACTERS = 6_000;
const MAX_PREVIEW_BYTES = 64 * 1024;
const FORMATTING = new Set([
  "p", "h1", "h2", "h3", "h4", "h5", "h6", "strong", "em", "b", "i", "s", "u",
  "sup", "sub", "br", "ol", "ul", "li", "blockquote", "pre", "code",
  "table", "thead", "tbody", "tfoot", "tr", "th", "td",
]);
const OMIT_CONTENT = new Set(["script", "style", "template", "iframe", "object", "noscript"]);
const TEXT_BREAKS = new Set(["br", "p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "blockquote", "pre", "tr", "th", "td"]);

function prefix(text: string, limit: number) {
  let count = 0;
  let end = 0;
  for (const character of text) {
    if (count === limit) break;
    count += 1;
    end += character.length;
  }
  return { text: text.slice(0, end), count };
}

function escapeText(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function textExcerpt(text: string): string {
  // 6,000 code points also fit in 64 KiB after UTF-8 encoding or JSON escaping.
  return prefix(text, MAX_CHARACTERS).text;
}

export function docxExcerpt(html: string | null | undefined, rawText: string): string {
  if (!html) return `<p>${escapeText(textExcerpt(rawText))}</p>`;

  type Node = DefaultTreeAdapterTypes.ChildNode;
  type Frame = { node: Node; closing?: string; textBreak?: boolean };
  const stack: Frame[] = [];
  function pushChildren(children: Node[]) {
    for (let i = children.length - 1; i >= 0; i--) stack.push({ node: children[i] });
  }

  const formatted: string[] = [];
  const plain: string[] = [];
  let formattedBytes = 0;
  let remaining = MAX_CHARACTERS;
  function append(markup: string) {
    if (formattedBytes > MAX_PREVIEW_BYTES) return;
    formattedBytes += Buffer.byteLength(markup);
    if (formattedBytes <= MAX_PREVIEW_BYTES) formatted.push(markup);
  }

  pushChildren(parseFragment(html).childNodes);
  // Walk iteratively so deeply nested legacy markup cannot exhaust the stack.
  while (stack.length) {
    const { node, closing, textBreak } = stack.pop()!;
    if (closing) {
      append(closing);
      if (textBreak) plain.push(" ");
      continue;
    }
    if (remaining === 0) continue;
    if ("value" in node) {
      const excerpt = prefix(node.value, remaining);
      remaining -= excerpt.count;
      plain.push(excerpt.text);
      append(escapeText(excerpt.text));
      continue;
    }
    if (!("tagName" in node) || node.namespaceURI !== "http://www.w3.org/1999/xhtml"
      || OMIT_CONTENT.has(node.tagName) || node.attrs.some(({ name }) => name === "hidden")) continue;
    if (FORMATTING.has(node.tagName)) {
      const tag = node.tagName === "h1" ? "h2" : node.tagName;
      append(`<${tag}>`);
      if (tag === "br") plain.push(" ");
      else stack.push({ node, closing: `</${tag}>`, textBreak: TEXT_BREAKS.has(tag) });
    }
    pushChildren(node.childNodes);
  }

  return formattedBytes <= MAX_PREVIEW_BYTES
    ? formatted.join("")
    : `<p>${escapeText(textExcerpt(plain.join("").trim()))}</p>`;
}
