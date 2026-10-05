// Guards the message catalogs against the "MISSING_MESSAGE" class of bug: a
// component referencing a translation key that no catalog defines renders a
// raw key (and logs a console warning) instead of failing any build or test.
// This sweep resolves each `t("key")` to its namespace statically and asserts
// the key exists in BOTH locales. It was added after a real
// miss (`auth.toSignIn`) survived every build/lint/test gate.

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { parse } from "@formatjs/icu-messageformat-parser";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
type Catalog = Record<string, Record<string, unknown>>;

function loadCatalog(locale: string): Catalog {
  return JSON.parse(readFileSync(join(ROOT, "messages", `${locale}.json`), "utf8"));
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    if (!/\.tsx?$/.test(name) || /\.test\.tsx?$/.test(name)) return [];
    return [full];
  });
}

/** Splits a call-argument body on commas that sit at nesting depth 0. */
function splitTopLevel(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of body) {
    if ("([{".includes(char)) depth += 1;
    else if (")]}".includes(char)) depth -= 1;
    if (char === "," && depth === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim()) parts.push(current);
  return parts.map((part) => part.trim());
}

interface Binding {
  varName: string;
  ns: string;
  index: number;
}

/**
 * Every `t`/`tCommon`-style translation binding in one file, with its position:
 * both `const t = useTranslations("ns")` and the
 * `const [a, t] = await Promise.all([..., getTranslations("ns")])` form.
 */
function bindings(source: string): Binding[] {
  const found: Binding[] = [];

  const simpleRe =
    /(?:const|let)\s+(\w+)\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)\(\s*["']([\w.]+)["']\s*\)/g;
  for (const m of source.matchAll(simpleRe)) {
    found.push({ varName: m[1], ns: m[2], index: m.index ?? 0 });
  }

  const destructureRe =
    /(?:const|let)\s*\[([^\]]+)\]\s*=\s*await\s+Promise\.all\(\s*\[([\s\S]*?)\]\s*\)/g;
  for (const m of source.matchAll(destructureRe)) {
    const names = m[1].split(",").map((name) => name.trim());
    const elements = splitTopLevel(m[2]);
    elements.forEach((element, position) => {
      const call = element.match(/(?:useTranslations|getTranslations)\(\s*["']([\w.]+)["']\s*\)/);
      const varName = names[position];
      if (call && varName) found.push({ varName, ns: call[1], index: m.index ?? 0 });
    });
  }

  return found.sort((a, b) => a.index - b.index);
}

/** Keys each binding resolves, scanning only its own scope (until the next binding of the same name). */
function usedKeys(source: string): { ns: string; key: string }[] {
  const all = bindings(source);
  const used: { ns: string; key: string }[] = [];
  for (const binding of all) {
    const next = all.find((other) => other.varName === binding.varName && other.index > binding.index);
    const segment = source.slice(binding.index, next ? next.index : source.length);
    const keyRe = new RegExp("\\b" + binding.varName + "\\(\\s*[\"']([\\w.]+)[\"']", "g");
    for (const m of segment.matchAll(keyRe)) used.push({ ns: binding.ns, key: m[1] });
  }
  return used;
}

describe("message catalogs", () => {
  const vi = loadCatalog("vi");
  const en = loadCatalog("en");

  it("define every statically referenced translation key in both locales", () => {
    const missing: string[] = [];
    for (const file of sourceFiles(join(ROOT, "src"))) {
      const source = readFileSync(file, "utf8");
      for (const { ns, key } of usedKeys(source)) {
        if (!(key in (en[ns] ?? {}))) missing.push(`${relative(ROOT, file)}: ${ns}.${key} [en]`);
        if (!(key in (vi[ns] ?? {}))) missing.push(`${relative(ROOT, file)}: ${ns}.${key} [vi]`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("carry display units inside value templates (provider data is unit-free)", () => {
    // regression guard: the dashboard accuracy stat shipped the
    // template "{pct}" and silently rendered "42" instead of "42%" — the
    // provider sends bare numbers, so the unit belongs to the template.
    for (const [locale, catalog] of [
      ["vi", vi.dashboard],
      ["en", en.dashboard],
    ] as const) {
      expect(String(catalog.recentAccuracyValue), locale).toMatch(/\{pct\}%$/);
    }
    // The Progress stat row follows the same rule: the hour and percent units
    // live in the value templates, never in page code.
    for (const [locale, catalog] of [
      ["vi", vi.progress],
      ["en", en.progress],
    ] as const) {
      expect(String(catalog.statHoursValue), locale).toMatch(/\{count\}h$/);
      expect(String(catalog.statAccuracyValue), locale).toMatch(/\{pct\}%$/);
    }
  });

  it("never put an em-dash in UI copy (the project conventions rule)", () => {
    // The catalogs ARE the UI copy; the project conventions forbid em-dashes there. This
    // rule was previously unenforced — an em-dash shipped in
    // dashboard.recentAccuracyEmptyValue and survived every gate.
    for (const [locale, catalog] of Object.entries({ vi, en })) {
      for (const [ns, entries] of Object.entries(catalog)) {
        for (const [key, value] of Object.entries(entries)) {
          expect(String(value), `${locale}.${ns}.${key}`).not.toContain("—");
        }
      }
    }
  });

  it("every message parses as valid ICU (a broken message renders the raw key)", () => {
    // `review.gapReason` used an ICU `select` with no `other`
    // clause, so next-intl threw INVALID_MESSAGE and the Review suggestion
    // rendered the literal key "review.gapReason". The key-existence sweep
    // above cannot see this — only a live render or a real parse does.
    for (const [locale, catalog] of Object.entries({ vi, en })) {
      for (const [ns, entries] of Object.entries(catalog)) {
        for (const [key, value] of Object.entries(entries)) {
          expect(
            () => parse(String(value)),
            `${locale}.${ns}.${key} is not valid ICU`,
          ).not.toThrow();
        }
      }
    }
  });

  it("keep vi and en in sync (same namespaces and keys)", () => {
    const problems: string[] = [];
    const namespaces = new Set([...Object.keys(en), ...Object.keys(vi)]);
    for (const ns of namespaces) {
      const viKeys = Object.keys(vi[ns] ?? {});
      const enKeys = Object.keys(en[ns] ?? {});
      for (const key of enKeys) if (!viKeys.includes(key)) problems.push(`${ns}.${key} [vi]`);
      for (const key of viKeys) if (!enKeys.includes(key)) problems.push(`${ns}.${key} [en]`);
    }
    expect(problems).toEqual([]);
  });
});
