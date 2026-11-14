// D1-backed auth store (phase 8 Task 4; phase 9a extends it): the SQL mapping
// for the pure cores in ./session.ts, ./reset-token.ts and ./otp.ts plus the
// users-table operations the auth actions need. Every statement is a single
// round trip (the D1Client sends one statement per request); timestamps
// follow the schema's one-convention ISO-Z format.

import { randomUUID } from "node:crypto";

import type { D1Client } from "@/lib/cloudflare/d1-client";

import type { EmailOtpRecord, EmailOtpStore } from "./otp";
import type { PasswordResetRecord, PasswordResetStore } from "./reset-token";
import type { SessionRecord, SessionStore } from "./session";

export interface AuthUserRow {
  id: string;
  email: string;
  password_hash: string;
  full_name: string;
  email_verified: number;
}

export interface AuthIdentityRecord {
  id: string;
  userId: string;
  provider: string;
  providerSub: string;
  createdAt: string;
}

export interface AuthIdentityStore {
  /** The OAuth linking key: one identity per provider account (UNIQUE in the schema). */
  findByProviderSub(provider: string, providerSub: string): Promise<AuthIdentityRecord | null>;
  listForUser(userId: string): Promise<AuthIdentityRecord[]>;
  insert(record: AuthIdentityRecord): Promise<void>;
}

interface SessionRow {
  id: string;
  user_id: string;
  token_hash: string;
  created_at: string;
  expires_at: string;
}

function toSessionRecord(row: SessionRow): SessionRecord {
  return {
    id: row.id,
    userId: row.user_id,
    tokenHash: row.token_hash,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

export interface D1AuthStore extends SessionStore {
  findUserByEmail(email: string): Promise<AuthUserRow | null>;
  findUserById(id: string): Promise<AuthUserRow | null>;
  /** Generates the id and created_at; email must already be normalized. */
  createUser(input: {
    email: string;
    passwordHash: string;
    fullName: string;
    emailVerified?: number;
  }): Promise<AuthUserRow>;
  setEmailVerified(userId: string, verified: number): Promise<void>;
  updatePasswordHash(userId: string, passwordHash: string): Promise<void>;
  /** Phase 9a stores, behind the pure cores' interfaces. */
  resetTokens: PasswordResetStore;
  otp: EmailOtpStore;
  /** Phase 9b: the provider-identity rows behind the Google OAuth flow. */
  identities: AuthIdentityStore;
}

function toResetRecord(row: {
  id: string;
  user_id: string;
  token_hash: string;
  created_at: string;
  expires_at: string;
}): PasswordResetRecord {
  return {
    id: row.id,
    userId: row.user_id,
    tokenHash: row.token_hash,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

function toOtpRecord(row: {
  id: string;
  user_id: string;
  code_hash: string;
  attempts: number;
  created_at: string;
  expires_at: string;
}): EmailOtpRecord {
  return {
    id: row.id,
    userId: row.user_id,
    codeHash: row.code_hash,
    attempts: row.attempts,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

export function createD1AuthStore(client: D1Client): D1AuthStore {
  return {
    async findByTokenHash(tokenHash) {
      const rows = await client.query<SessionRow>(
        "select id, user_id, token_hash, created_at, expires_at from auth_sessions where token_hash = ?",
        [tokenHash],
      );
      const row = rows[0];
      return row ? toSessionRecord(row) : null;
    },

    async insert(record) {
      await client.query(
        "insert into auth_sessions (id, user_id, token_hash, created_at, expires_at) values (?, ?, ?, ?, ?)",
        [record.id, record.userId, record.tokenHash, record.createdAt, record.expiresAt],
      );
    },

    async renew(tokenHash, expiresAt) {
      await client.query("update auth_sessions set expires_at = ? where token_hash = ?", [
        expiresAt,
        tokenHash,
      ]);
    },

    async deleteByTokenHash(tokenHash) {
      await client.query("delete from auth_sessions where token_hash = ?", [tokenHash]);
    },

    async deleteExpired(nowIso) {
      await client.query("delete from auth_sessions where expires_at <= ?", [nowIso]);
    },

    async deleteAllForUser(userId) {
      await client.query("delete from auth_sessions where user_id = ?", [userId]);
    },

    async findUserByEmail(email) {
      const rows = await client.query<AuthUserRow>(
        "select id, email, password_hash, full_name, email_verified from users where email = ?",
        [email],
      );
      return rows[0] ?? null;
    },

    async findUserById(id) {
      const rows = await client.query<AuthUserRow>(
        "select id, email, password_hash, full_name, email_verified from users where id = ?",
        [id],
      );
      return rows[0] ?? null;
    },

    async createUser(input) {
      const row: AuthUserRow = {
        id: randomUUID(),
        email: input.email,
        password_hash: input.passwordHash,
        full_name: input.fullName,
        email_verified: input.emailVerified ?? 0,
      };
      await client.query(
        "insert into users (id, email, password_hash, full_name, email_verified, created_at) values (?, ?, ?, ?, ?, ?)",
        [row.id, row.email, row.password_hash, row.full_name, row.email_verified, new Date().toISOString()],
      );
      return row;
    },

    async setEmailVerified(userId, verified) {
      await client.query("update users set email_verified = ? where id = ?", [verified, userId]);
    },

    async updatePasswordHash(userId, passwordHash) {
      await client.query("update users set password_hash = ? where id = ?", [passwordHash, userId]);
    },

    resetTokens: {
      async insert(record) {
        await client.query(
          "insert into password_resets (id, user_id, token_hash, created_at, expires_at) values (?, ?, ?, ?, ?)",
          [record.id, record.userId, record.tokenHash, record.createdAt, record.expiresAt],
        );
      },

      async findByTokenHash(tokenHash) {
        const rows = await client.query<{
          id: string;
          user_id: string;
          token_hash: string;
          created_at: string;
          expires_at: string;
        }>(
          "select id, user_id, token_hash, created_at, expires_at from password_resets where token_hash = ?",
          [tokenHash],
        );
        const row = rows[0];
        return row ? toResetRecord(row) : null;
      },

      async deleteById(id) {
        await client.query("delete from password_resets where id = ?", [id]);
      },

      async deleteAllForUser(userId) {
        await client.query("delete from password_resets where user_id = ?", [userId]);
      },

      async deleteExpired(nowIso) {
        await client.query("delete from password_resets where expires_at <= ?", [nowIso]);
      },
    },

    otp: {
      async insert(record) {
        await client.query(
          "insert into email_otp (id, user_id, code_hash, attempts, created_at, expires_at) values (?, ?, ?, ?, ?, ?)",
          [record.id, record.userId, record.codeHash, record.attempts, record.createdAt, record.expiresAt],
        );
      },

      // The unique index guarantees at most one live row per user; limit 1
      // keeps the read honest even if that invariant were ever relaxed.
      async findCurrent(userId) {
        const rows = await client.query<{
          id: string;
          user_id: string;
          code_hash: string;
          attempts: number;
          created_at: string;
          expires_at: string;
        }>(
          "select id, user_id, code_hash, attempts, created_at, expires_at from email_otp where user_id = ? order by created_at desc limit 1",
          [userId],
        );
        const row = rows[0];
        return row ? toOtpRecord(row) : null;
      },

      async deleteById(id) {
        await client.query("delete from email_otp where id = ?", [id]);
      },

      async deleteAllForUser(userId) {
        await client.query("delete from email_otp where user_id = ?", [userId]);
      },

      async deleteExpired(nowIso) {
        await client.query("delete from email_otp where expires_at <= ?", [nowIso]);
      },

      async setAttempts(id, attempts) {
        await client.query("update email_otp set attempts = ? where id = ?", [attempts, id]);
      },
    },

    identities: {
      async findByProviderSub(provider, providerSub) {
        const rows = await client.query<{
          id: string;
          user_id: string;
          provider: string;
          provider_sub: string;
          created_at: string;
        }>(
          "select id, user_id, provider, provider_sub, created_at from auth_identities where provider = ? and provider_sub = ?",
          [provider, providerSub],
        );
        const row = rows[0];
        return row
          ? {
              id: row.id,
              userId: row.user_id,
              provider: row.provider,
              providerSub: row.provider_sub,
              createdAt: row.created_at,
            }
          : null;
      },

      async listForUser(userId) {
        const rows = await client.query<{
          id: string;
          user_id: string;
          provider: string;
          provider_sub: string;
          created_at: string;
        }>(
          "select id, user_id, provider, provider_sub, created_at from auth_identities where user_id = ? order by created_at",
          [userId],
        );
        return rows.map((row) => ({
          id: row.id,
          userId: row.user_id,
          provider: row.provider,
          providerSub: row.provider_sub,
          createdAt: row.created_at,
        }));
      },

      async insert(record) {
        await client.query(
          "insert into auth_identities (id, user_id, provider, provider_sub, created_at) values (?, ?, ?, ?, ?)",
          [record.id, record.userId, record.provider, record.providerSub, record.createdAt],
        );
      },
    },
  };
}
