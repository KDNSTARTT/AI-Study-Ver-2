// Password-reset token core (phase 9a). The session-token pattern, repeated:
// pure logic over injected async stores (the D1 store lands in phase 9a
// Task 4; tests inject in-memory ones). The raw 32-byte token exists exactly
// once (in the reset email's link); only its SHA-256 hash is stored, so a
// leaked database yields nothing. Tokens live 60 minutes, are single-use
// (the whole user's pending rows die on success) and a successful reset
// revokes ALL of the user's sessions.

import { randomBytes, randomUUID } from "node:crypto";

import { hashToken } from "./session";

export const RESET_TTL_MS = 60 * 60 * 1000;

export interface PasswordResetRecord {
  id: string;
  userId: string;
  tokenHash: string;
  createdAt: string;
  expiresAt: string;
}

export interface PasswordResetStore {
  insert(record: PasswordResetRecord): Promise<void>;
  findByTokenHash(tokenHash: string): Promise<PasswordResetRecord | null>;
  deleteById(id: string): Promise<void>;
  /** Single-use, widened: a success kills the user's other pending tokens too. */
  deleteAllForUser(userId: string): Promise<void>;
  deleteExpired(nowIso: string): Promise<void>;
}

/** The slice of the session store a successful reset needs (session.ts store grows the method in Task 4). */
export interface SessionRevoker {
  deleteAllForUser(userId: string): Promise<void>;
}

export interface CreateResetTokenOptions {
  now?: Date;
  ttlMs?: number;
  /** Test seam: the real generator is 32 random bytes, base64url (like sessions). */
  token?: string;
}

export async function createResetToken(
  store: PasswordResetStore,
  userId: string,
  options?: CreateResetTokenOptions,
): Promise<{ token: string; expiresAt: string }> {
  const now = options?.now ?? new Date();
  const ttlMs = options?.ttlMs ?? RESET_TTL_MS;
  await store.deleteExpired(now.toISOString());

  const token = options?.token ?? randomBytes(32).toString("base64url");
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + ttlMs).toISOString();
  await store.insert({
    id: randomUUID(),
    userId,
    tokenHash: hashToken(token),
    createdAt,
    expiresAt,
  });
  return { token, expiresAt };
}

export interface ConsumeResetTokenServices {
  resetTokens: PasswordResetStore;
  sessions: SessionRevoker;
}

export async function consumeResetToken(
  services: ConsumeResetTokenServices,
  token: string,
  options?: { now?: Date },
): Promise<{ userId: string } | null> {
  const now = (options?.now ?? new Date()).toISOString();
  const record = await services.resetTokens.findByTokenHash(hashToken(token));
  if (!record) return null;

  if (record.expiresAt <= now) {
    await services.resetTokens.deleteById(record.id);
    return null;
  }

  // Single-use, and not just for this row: every pending token of the user
  // dies (the email link was proof of ownership; the stale ones are noise).
  await services.resetTokens.deleteAllForUser(record.userId);
  // A successful reset revokes ALL of the user's sessions (the plan's contract).
  await services.sessions.deleteAllForUser(record.userId);
  return { userId: record.userId };
}
