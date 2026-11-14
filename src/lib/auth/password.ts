// Password hashing for the self-built auth (phase 8). scrypt via node:crypto
// with a per-hash random salt; the stored form is `scrypt$<salt hex>$<hash hex>`
// so the parameters can evolve later without migrating the column.

import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scryptDerive = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number,
) => Promise<Buffer>;

const SALT_BYTES = 16;
const KEY_BYTES = 64;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const derived = await scryptDerive(password, salt, KEY_BYTES);
  return `scrypt$${salt.toString("hex")}$${derived.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltHex, hashHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;

  const salt = Buffer.from(saltHex, "hex");
  const expected = Buffer.from(hashHex, "hex");
  // Buffer.from silently drops non-hex input, so a corrupt row could decode
  // to an empty buffer; only the exact stored shape is verifiable.
  if (salt.length !== SALT_BYTES || expected.length !== KEY_BYTES) return false;

  const derived = await scryptDerive(password, salt, KEY_BYTES);
  return timingSafeEqual(expected, derived);
}

// Phase 9a: Google-created users (phase 9b) store an unknowable NON-scrypt
// sentinel in the NOT NULL column (verify always answers false), so
// "usable password" is exactly "the row carries a scrypt hash". The account
// page and the forgot-password flow branch on this.
export function hasUsablePassword(passwordHash: string): boolean {
  return passwordHash.startsWith("scrypt$");
}
