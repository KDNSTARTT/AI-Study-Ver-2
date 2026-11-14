// The /account page's guarded read (phase 9a): the session cookie resolves
// the user row, never caller input. Read-only on purpose — the session
// resolver in data-provider owns the renewal policy; renewing here too would
// double the write. A missing/stale cookie throws NotSignedInError so the
// page redirects to /sign-in like every other guarded RSC read.

import { cookies } from "next/headers";

import { NotSignedInError } from "@/lib/data-provider";
import { d1Env } from "@/lib/cloudflare/config";
import { D1Client } from "@/lib/cloudflare/d1-client";

import { createD1AuthStore, type AuthUserRow } from "./d1-store";
import { hashToken, SESSION_COOKIE_NAME } from "./session";

export async function getAuthUserRow(): Promise<AuthUserRow> {
  const env = d1Env();
  if (!env) throw new NotSignedInError();

  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) throw new NotSignedInError();

  const store = createD1AuthStore(new D1Client(env));
  const session = await store.findByTokenHash(hashToken(token));
  if (!session || session.expiresAt <= new Date().toISOString()) throw new NotSignedInError();

  const user = await store.findUserById(session.userId);
  if (!user) throw new NotSignedInError();
  return user;
}
