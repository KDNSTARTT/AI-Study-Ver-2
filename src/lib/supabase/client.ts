import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

import { supabaseEnv } from "./config";

// Browser client, only used by the sign-in form for the OAuth redirect
// handoff. All data access stays server-side through the DataProvider seam.
export function createSupabaseBrowserClient(): SupabaseClient {
  const env = supabaseEnv();
  if (!env) {
    throw new Error(
      "Supabase is not configured: missing NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY",
    );
  }

  return createBrowserClient(env.url, env.anonKey);
}
