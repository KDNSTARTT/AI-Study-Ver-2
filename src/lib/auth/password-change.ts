import { createHmac, randomUUID } from "node:crypto";

import type { D1Client } from "@/lib/cloudflare/d1-client";
import { generateOtpCode, OTP_MAX_ATTEMPTS, OTP_TTL_MS } from "./otp";
import type { SessionRecord } from "./session";

function hashCode(token: string, code: string): string {
  return createHmac("sha256", token).update(`password-change:${code}`).digest("hex");
}

type PendingState = { attempts: number; expires_at: string };

export function passwordChangeStore(client: D1Client, session: SessionRecord, token: string) {
  // All operations re-check the session in SQL so a concurrent revocation
  // cannot complete a previously authorized request.
  const requestScope = `
    request_id = ? and session_id in (
      select id from auth_sessions where id = ? and user_id = ? and expires_at > ?
    )`;
  const currentPassword = `
    current_password_hash = (select password_hash from users where id = ?)`;

  return {
    async start(currentPasswordHash: string, newPasswordHash: string) {
      const now = new Date();
      const requestId = randomUUID();
      const code = generateOtpCode();
      const rows = await client.query(
        `insert into password_change_requests
           (session_id, request_id, code_hash, current_password_hash, new_password_hash, expires_at)
         select s.id, ?, ?, u.password_hash, ?, ?
         from auth_sessions s join users u on u.id = s.user_id
         where s.id = ? and s.user_id = ? and s.expires_at > ? and u.password_hash = ?
         on conflict (session_id) do update set
           request_id = excluded.request_id,
           code_hash = excluded.code_hash,
           current_password_hash = excluded.current_password_hash,
           new_password_hash = excluded.new_password_hash,
           expires_at = excluded.expires_at,
           attempts = 0
         where password_change_requests.code_hash <> excluded.code_hash
         returning request_id`,
        [requestId, hashCode(token, code), newPasswordHash, new Date(now.getTime() + OTP_TTL_MS).toISOString(),
          session.id, session.userId, now.toISOString(), currentPasswordHash],
      );
      return rows.length ? { requestId, code } : null;
    },

    async resend(requestId: string, deliver: (code: string) => Promise<boolean>) {
      const [previous] = await client.query<{ code_hash: string }>(
        `select code_hash from password_change_requests where ${requestScope} and ${currentPassword}`,
        [requestId, session.id, session.userId, new Date().toISOString(), session.userId],
      );
      if (!previous) return "invalid";

      let code: string;
      let codeHash: string;
      do {
        code = generateOtpCode();
        codeHash = hashCode(token, code);
      } while (codeHash === previous.code_hash);
      if (!(await deliver(code))) return "email_failed";

      // Keep the old code usable until delivery is accepted. Replace only
      // the code we read, since another resend or confirmation may have won.
      const now = new Date();
      const rows = await client.query(
        `update password_change_requests set code_hash = ?, expires_at = ?, attempts = 0
         where ${requestScope} and ${currentPassword} and code_hash = ?
         returning request_id`,
        [codeHash, new Date(now.getTime() + OTP_TTL_MS).toISOString(),
          requestId, session.id, session.userId, now.toISOString(), session.userId, previous.code_hash],
      );
      return rows.length ? "sent" : "invalid";
    },

    async confirm(requestId: string, code: string) {
      const now = new Date().toISOString();
      const scope = [requestId, session.id, session.userId, now];
      const codeHash = hashCode(token, code);
      const validRequest = `${requestScope} and expires_at > ? and attempts < ?`;
      const validParams = [...scope, now, OTP_MAX_ATTEMPTS];

      // Apply the bound hash and consume its request in one transaction. The
      // original hash check also rejects changes authorized before a reset
      // or a password change in another session.
      const [changed, , , current] = await client.batch([
        {
          sql: `update users set password_hash = (
                  select new_password_hash from password_change_requests
                  where ${validRequest} and code_hash = ? and current_password_hash = users.password_hash
                )
                where id = ? and exists (
                  select 1 from password_change_requests
                  where ${validRequest} and code_hash = ? and current_password_hash = users.password_hash
                )
                returning id`,
          params: [...validParams, codeHash, session.userId, ...validParams, codeHash],
        },
        {
          sql: `delete from password_change_requests where ${validRequest} and code_hash = ?
                  and new_password_hash = (select password_hash from users where id = ?)`,
          params: [...validParams, codeHash, session.userId],
        },
        {
          sql: `update password_change_requests set attempts = attempts + 1
                where ${validRequest} and ${currentPassword} and code_hash <> ?`,
          params: [...validParams, session.userId, codeHash],
        },
        {
          sql: `select attempts, expires_at from password_change_requests
                where ${requestScope} and ${currentPassword}`,
          params: [...scope, session.userId],
        },
      ]);
      if (changed.length) return "confirmed";
      const pending = current[0] as PendingState | undefined;
      if (pending && pending.expires_at <= now) return "expired";
      return pending?.attempts === OTP_MAX_ATTEMPTS ? "locked" : "invalid";
    },
  };
}
