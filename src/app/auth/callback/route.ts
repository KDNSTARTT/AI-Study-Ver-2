import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";

import { supabaseEnv } from "@/lib/supabase/config";

// OAuth / email-link code exchange: Supabase redirects here with ?code=...;
// the session cookies are set, then the user continues into the app.
export async function GET(request: NextRequest) {
  const env = supabaseEnv();
  const { origin } = new URL(request.url);
  if (!env) return NextResponse.redirect(`${origin}/sign-in`);

  const cookieStore = await cookies();
  const supabase = createServerClient(env.url, env.anonKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (cookieList) => {
        cookieList.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
      },
    },
  });

  const code = new URL(request.url).searchParams.get("code");
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(`${origin}/`);
  }

  return NextResponse.redirect(`${origin}/sign-in?error=oauth`);
}
