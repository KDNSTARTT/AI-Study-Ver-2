// Mode switch of the whole app: when the Supabase env vars are present the app
// runs in real mode (sign-in required, all data through RLS); otherwise it
// falls back to the mock provider (no auth gate).

export interface SupabaseEnv {
  url: string;
  anonKey: string;
}

export function supabaseEnv(): SupabaseEnv | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    // A production deploy missing the env must fail loudly — falling back to
    // the mock provider there would serve every route with no auth gate.
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "Supabase is not configured: NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are required in production",
      );
    }
    return null;
  }
  return { url, anonKey };
}

export function isSupabaseConfigured(): boolean {
  return supabaseEnv() !== null;
}
