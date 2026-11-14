import { describe, expect, it } from "vitest";
import { normalizeEmail } from "./email";

describe("normalizeEmail", () => {
  it("trims and lowercases", () => {
    expect(normalizeEmail("  Student@Example.COM ")).toBe("student@example.com");
  });

  it("keeps the local part readable while casing the domain", () => {
    expect(normalizeEmail("D1Audit.Test@Gmail.com")).toBe("d1audit.test@gmail.com");
  });

  it("leaves an already-normalized email unchanged", () => {
    expect(normalizeEmail("student@example.com")).toBe("student@example.com");
  });
});
