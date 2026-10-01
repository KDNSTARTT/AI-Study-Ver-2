"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { createSupabaseServerClient } from "@/lib/supabase/server";

// Error keys the sign-in form maps to catalog strings (never raw provider text).
export type AuthError = "invalid_credentials" | "email_taken" | "generic";

export interface SignInResult {
  ok: boolean;
  error?: AuthError;
}

export interface SignUpResult {
  ok: boolean;
  error?: AuthError;
  /** true when the project requires email confirmation: no session yet */
  needsEmailConfirm?: boolean;
}

export async function signInAction(email: string, password: string): Promise<SignInResult> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) {
    return { ok: false, error: error.status === 400 ? "invalid_credentials" : "generic" };
  }
  return { ok: true };
}

export async function signUpAction(input: {
  email: string;
  password: string;
  fullName: string;
}): Promise<SignUpResult> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signUp({
    email: input.email.trim(),
    password: input.password,
    options: { data: { full_name: input.fullName.trim() } },
  });
  if (error) {
    const taken = error.status === 422 || /already registered|already exists/i.test(error.message);
    return { ok: false, error: taken ? "email_taken" : "generic" };
  }
  if (!data.session) return { ok: true, needsEmailConfirm: true };
  return { ok: true };
}

export async function signInWithGoogleAction(): Promise<{ ok: boolean; url?: string }> {
  const supabase = await createSupabaseServerClient();
  const head = await headers();
  const origin = head.get("origin") ?? "http://localhost:3000";
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${origin}/auth/callback` },
  });
  if (error || !data.url) return { ok: false };
  return { ok: true, url: data.url };
}

export async function signOutAction(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/sign-in");
}
