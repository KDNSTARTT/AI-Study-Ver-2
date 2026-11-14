import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "./password";

describe("hashPassword/verifyPassword", () => {
  it("round-trips a correct password and rejects a wrong one", async () => {
    const stored = await hashPassword("mat-khau-ro");

    expect(await verifyPassword("mat-khau-ro", stored)).toBe(true);
    expect(await verifyPassword("mat-khau-sai", stored)).toBe(false);
  });

  it("stores the scrypt$<salt>$<hash> form with hex components", async () => {
    const stored = await hashPassword("another-password");
    const [scheme, saltHex, hashHex] = stored.split("$");

    expect(scheme).toBe("scrypt");
    expect(saltHex).toMatch(/^[0-9a-f]{32}$/);
    expect(hashHex).toMatch(/^[0-9a-f]{128}$/);
  });

  it("salts every hash independently", async () => {
    const a = await hashPassword("same-password");
    const b = await hashPassword("same-password");

    expect(a).not.toBe(b);
    expect(await verifyPassword("same-password", a)).toBe(true);
    expect(await verifyPassword("same-password", b)).toBe(true);
  });

  it("is case-sensitive about the password itself", async () => {
    const stored = await hashPassword("Abc");

    expect(await verifyPassword("abc", stored)).toBe(false);
  });

  it("answers false on malformed stored hashes instead of throwing", async () => {
    await expect(verifyPassword("x", "")).resolves.toBe(false);
    await expect(verifyPassword("x", "not-a-hash")).resolves.toBe(false);
    await expect(verifyPassword("x", "bcrypt$aa$bb")).resolves.toBe(false);
    await expect(verifyPassword("x", "scrypt$")).resolves.toBe(false);
    await expect(verifyPassword("x", "scrypt$zz$zz")).resolves.toBe(false);
  });
});
