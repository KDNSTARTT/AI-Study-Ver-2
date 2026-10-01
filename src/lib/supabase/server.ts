import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

import { supabaseEnv } from "./config";

// Request-scoped client bound to the Next.js cookie store. Every query runs as
// the signed-in user, so RLS enforces per-user isolation. The service role key
// is deliberately not used here.
export async function createSupabaseServerClient(): Promise<SupabaseClient> {
  const env = supabaseEnv();
  if (!env) {
    throw new Error(
      "Supabase is not configured: missing NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY",
    );
  }

  const cookieStore = await cookies();
  return createServerClient(env.url, env.anonKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (cookieList) => {
        try {
          cookieList.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Server Components cannot write cookies; token refresh is handled in middleware.
        }
      },
    },
  });
}
