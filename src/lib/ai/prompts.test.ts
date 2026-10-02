import { describe, expect, it } from "vitest";

import { buildAnalysisMessages, prepareAnalysisInput } from "./prompts";

describe("prepareAnalysisInput", () => {
  it("trims surrounding whitespace", () => {
    expect(prepareAnalysisInput("  hello  \n")).toBe("hello");
  });

  it("passes text at or under the 24k budget through unchanged", () => {
    const text = "a".repeat(24_000);
    expect(prepareAnalysisInput(text)).toBe(text);
  });

  it("samples text over the budget across the document (head + middle + tail)", () => {
    const text = Array.from({ length: 30_000 }, (_, i) => String.fromCharCode(97 + (i % 26))).join("");
    const sampled = prepareAnalysisInput(text);
    expect(sampled.startsWith(text.slice(0, 12_000))).toBe(true);
    expect(sampled.endsWith(text.slice(-6_000))).toBe(true);
    expect(sampled.split("\n\n[…]\n\n").length).toBe(3);
  });
});

describe("buildAnalysisMessages", () => {
  it("system prompt fixes the JSON shape and the language rule", () => {
    const { system } = buildAnalysisMessages("Nội dung tài liệu.");
    expect(system).toContain("JSON");
    expect(system).toContain("summary");
    expect(system).toContain("topics");
    expect(system).toContain("keyConcepts");
    expect(system).toContain("keywords");
    expect(system).toContain("reviewQuestions");
    expect(system).toMatch(/same language/i);
    expect(system).toMatch(/partial excerpt/i);
  });

  it("user message carries the material text under a short label", () => {
    const { user } = buildAnalysisMessages("Nội dung tài liệu.");
    expect(user.startsWith("Material text:")).toBe(true);
    expect(user).toContain("Nội dung tài liệu.");
  });
});
