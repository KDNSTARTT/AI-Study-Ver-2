// Guards the message catalogs against the "MISSING_MESSAGE" class of bug: a
// component referencing a translation key that no catalog defines renders a
// raw key (and logs a console warning) instead of failing any build or test.
// This sweep resolves each `t("key")` to its namespace statically and asserts
// the key exists in BOTH locales. It was added in Phase 3 Task 6 after a real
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
    // Collect every quoted word literal inside the binding's t() call
    // arguments: plain t("key"), ternary chains (t(x === "a" ? "a" : "b"))
    // and ?? fallbacks (t(result.error ?? "generic")) all feed t() literal
    // keys. Map-fed calls (t(key.name)) are covered by DYNAMIC_KEY_MAPS.
    const keyRe = new RegExp("\\b" + binding.varName + "\\s*\\(([^;{}]+?)\\)", "g");
    for (const call of segment.matchAll(keyRe)) {
      // Comparison literals (=== "ai_edited") are values, not catalog keys.
      const args = call[1].replace(/\b\s*[!=]==? \s*["\']\w+["\']/g, "");
      for (const literal of args.matchAll(/["\'](\w+)["\']/g)) {
        used.push({ ns: binding.ns, key: literal[1] });
      }
    }
  }
  const seen = new Set<string>();
  return used.filter(({ ns, key }) => {
    const id = `${ns}.${key}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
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
    // Task 3 regression guard: the dashboard accuracy stat shipped the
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

  it("never put an em-dash in UI copy (AGENTS.md rule)", () => {
    // The catalogs ARE the UI copy; AGENTS.md forbids em-dashes there. This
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
    // Phase 4 Task 7: `review.gapReason` used an ICU `select` with no `other`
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

// ---------- Phase 5 Task 6: dynamic key maps + provider-emitted keys ----------

/**
 * Component-side maps whose VALUES are catalog keys (the literal key sweep
 * cannot see them: `t(key.name)` matches no `t("literal")` regex). When a new
 * map of this shape appears, add it here.
 */
const DYNAMIC_KEY_MAPS: { file: string; ns: string; constName: string }[] = [
  { file: "src/components/flashcards/flashcard-review.tsx", ns: "flashcards", constName: "RATING_LABEL_KEY" },
  { file: "src/components/materials/material-row.tsx", ns: "materials", constName: "TYPE_LABEL_KEY" },
  { file: "src/components/materials/material-row.tsx", ns: "materials", constName: "STATUS_LABEL_KEY" },
  { file: "src/components/plan/plan-entry-dialog.tsx", ns: "plan", constName: "PLAN_ACTIVITY_LABELS" },
  { file: "src/components/plan/plan-week-grid.tsx", ns: "plan", constName: "AUTOMATIC_LABELS" },
  { file: "src/components/progress/gap-list.tsx", ns: "progress", constName: "SEVERITY_KEY" },
  { file: "src/components/progress/gamification-block.tsx", ns: "progress", constName: "ACHIEVEMENT_KEY" },
  { file: "src/components/review/gap-panel.tsx", ns: "review", constName: "SEVERITY_KEY" },
  { file: "src/components/review/gap-panel.tsx", ns: "review", constName: "ERROR_KEY" },
  { file: "src/components/review/review-suggestion-list.tsx", ns: "review", constName: "KIND_LABEL_KEY" },
  { file: "src/components/review/review-suggestion-list.tsx", ns: "review", constName: "KIND_TITLE_KEY" },
  { file: "src/components/review/review-suggestion-list.tsx", ns: "review", constName: "KIND_REASON_KEY" },
  { file: "src/components/review/review-suggestion-list.tsx", ns: "review", constName: "KIND_META_KEY" },
  { file: "src/components/progress/session-list.tsx", ns: "progress", constName: "KIND_LABEL_KEY" },
  { file: "src/app/(app)/quiz/[id]/page.tsx", ns: "common", constName: "SOURCE_KEY" },
  { file: "src/components/tutor/tutor-chat.tsx", ns: "tutor", constName: "ERROR_KEY" },
  { file: "src/components/tutor/tutor-chat.tsx", ns: "tutor", constName: "SUGGESTION_KEYS" },
  { file: "src/app/(app)/lessons/[id]/page.tsx", ns: "common", constName: "SOURCE_KEY" },
];

/** Extracts the quoted values of one `const <name> = {...}` / `= [...] as const` map. */
function constBlockKeys(source: string, constName: string): string[] {
  const block = source.match(new RegExp(`const ${constName}\\b[^=]*= ([\\s\\S]*?);`));
  if (!block) throw new Error(`dynamic key map ${constName} not found`);
  return [...block[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
}

describe("dynamic key maps (Phase 4/5)", () => {
  const vi = loadCatalog("vi");
  const en = loadCatalog("en");

  it("resolve every dynamic key map value in both locales", () => {
    const missing: string[] = [];
    for (const { file, ns, constName } of DYNAMIC_KEY_MAPS) {
      const source = readFileSync(join(ROOT, file), "utf8");
      for (const key of constBlockKeys(source, constName)) {
        if (!(key in (vi[ns] ?? {}))) missing.push(`${file}: ${ns}.${key} [vi]`);
        if (!(key in (en[ns] ?? {}))) missing.push(`${file}: ${ns}.${key} [en]`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("give every provider-emitted focus key its dashboard templates", () => {
    // The dashboard renders provider-sent keys through `${key}Title/Detail/Meta`
    // and `${key}Label/Value` templates; a new key without its templates is a
    // raw-key render no other guard sees.
    const focusSource = readFileSync(join(ROOT, "src/lib/focus.ts"), "utf8");
    const typesSource = readFileSync(join(ROOT, "src/lib/types.ts"), "utf8");
    const union = typesSource.match(/FocusActionKey = ([^;]+);/);
    const actionKeys = new Set(
      [...(union?.[1] ?? "").matchAll(/"(\w+)"/g)].map((m) => m[1]),
    );
    const statKeys = new Set(
      [...focusSource.matchAll(/key: "(\w+)"/g)]
        .map((m) => m[1])
        .filter((key) => !actionKeys.has(key)),
    );
    expect(actionKeys.size).toBeGreaterThan(0);
    expect(statKeys.size).toBeGreaterThan(0);

    const missing: string[] = [];
    for (const [locale, catalog] of [
      ["vi", vi.dashboard],
      ["en", en.dashboard],
    ] as const) {
      for (const key of actionKeys) {
        for (const suffix of ["Title", "Detail", "Meta"]) {
          if (!(`${key}${suffix}` in catalog)) missing.push(`${locale}: dashboard.${key}${suffix}`);
        }
      }
      for (const key of statKeys) {
        for (const suffix of ["Label", "Value"]) {
          if (!(`${key}${suffix}` in catalog)) missing.push(`${locale}: dashboard.${key}${suffix}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});

describe("hardcoded UI copy (Phase 5 Task 6)", () => {
  it("keeps Vietnamese UI copy in the catalogs, not the component source", () => {
    // Mock demo content (src/lib/mock) is the one allowed Vietnamese home;
    // components and app screens must hold zero Vietnamese outside comments.
    const vietChar =
      /[àáảãạăằắẳẵặâấầẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵđ]/i;
    const offenders: string[] = [];
    for (const dir of ["src/components", "src/app"]) {
      for (const file of sourceFiles(join(ROOT, dir))) {
        const withoutLineComments = readFileSync(file, "utf8")
          .split("\n")
          .filter((line) => !line.trim().startsWith("//"))
          .join("\n");
        if (vietChar.test(withoutLineComments)) offenders.push(relative(ROOT, file));
      }
    }
    expect(offenders).toEqual([]);
  });
});
