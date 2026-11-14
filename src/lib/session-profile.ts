import { cache } from "react";
import { redirect } from "next/navigation";

import { NotSignedInError, getDataProvider, type DataProvider } from "@/lib/data-provider";
import type { Profile } from "@/lib/types";

/**
 * Per-request memoized profile. The app shell (sidebar identity, topbar badges)
 * and the dashboard greeting both need it, and React's `cache` collapses those
 * into a single provider call per render.
 *
 * An unauthenticated load (no/expired session cookie) is a routing concern, not
 * a data error: it redirects to /sign-in instead of reaching the error
 * boundary. Any other failure (D1 down, SQL broken) still throws.
 */
export const getSessionProfile = cache(async (): Promise<Profile> => {
  try {
    return await getDataProvider().getProfile();
  } catch (error) {
    if (error instanceof NotSignedInError) redirect("/sign-in");
    throw error;
  }
});

/**
 * The session-guarded provider for RSC reads (phase 8 Task 7, audit-Task-4
 * option T1). The middleware only checks cookie presence, so with a stale or
 * forged cookie EVERY provider read throws NotSignedInError; guarding only
 * getSessionProfile left the layout's parallel reads and the pages' direct
 * reads racing the redirect into the error boundary — proven live by revoking
 * the session row and opening /tasks. Every RSC read goes through this one
 * guarded helper: a stale cookie redirects to /sign-in, a real data error
 * still reaches the boundary. Server actions keep the raw provider (a
 * redirect is a page concern, not an action result).
 */
export const getSessionProvider = cache((): DataProvider => {
  const provider = getDataProvider();
  return new Proxy(provider, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      const method = value as (...args: unknown[]) => unknown;
      return async (...args: unknown[]) => {
        try {
          return await method.apply(target, args);
        } catch (error) {
          if (error instanceof NotSignedInError) redirect("/sign-in");
          throw error;
        }
      };
    },
  });
});
