// Session core for the self-built auth (phase 8). Pure logic over an injected
// async store: the D1-backed store lands in d1-store.ts, tests inject an
// in-memory one. Only the SHA-256 hash of the token is stored, so a leaked
// database does not yield usable sessions; the raw token exists once, in the
// cookie. Creation and revocation live here; the production validation path
// (with its half-life renewal policy) is the D1 session resolver in
// data-provider.ts — the only place a session is read back.

import { createHash, randomBytes, randomUUID } from "node:crypto";

import { SESSION_COOKIE_NAME, SESSION_TTL_MS } from "./session-constants";

export { SESSION_COOKIE_NAME, SESSION_TTL_MS };

export interface SessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  createdAt: string;
  expiresAt: string;
}

export interface SessionStore {
  findByTokenHash(tokenHash: string): Promise<SessionRecord | null>;
  insert(record: SessionRecord): Promise<void>;
  renew(tokenHash: string, expiresAt: string): Promise<void>;
  deleteByTokenHash(tokenHash: string): Promise<void>;
  deleteExpired(nowIso: string): Promise<void>;
  /** Phase 9a: a successful password reset revokes ALL of the user's sessions. */
  deleteAllForUser(userId: string): Promise<void>;
}

export interface CreateSessionOptions {
  now?: Date;
  ttlMs?: number;
  /** Test seam: the real generator is 32 random bytes, base64url. */
  token?: string;
}

export interface CreatedSession {
  /** Raw token — goes into the cookie exactly once, never stored. */
  token: string;
  expiresAt: string;
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

export async function createSession(
  store: SessionStore,
  userId: string,
  options?: CreateSessionOptions,
): Promise<CreatedSession> {
  const now = options?.now ?? new Date();
  const ttlMs = options?.ttlMs ?? SESSION_TTL_MS;
  await store.deleteExpired(now.toISOString());

  const token = options?.token ?? generateToken();
  const record: SessionRecord = {
    id: randomUUID(),
    userId,
    tokenHash: hashToken(token),
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
  };
  await store.insert(record);
  return { token, expiresAt: record.expiresAt };
}

export async function revokeSession(
  store: SessionStore,
  token: string | undefined,
): Promise<void> {
  if (!token) return;
  await store.deleteByTokenHash(hashToken(token));
}
