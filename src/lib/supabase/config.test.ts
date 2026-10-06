import { afterEach, describe, expect, it } from "vitest";

import { isSupabaseConfigured, supabaseEnv } from "./config";

// supabaseEnv reads process.env at call time; every test mutates a fresh copy
// and afterEach restores the original so other suites are untouched.
const ORIGINAL_ENV = { ...process.env };

function withEnv(vars: Record<string, string | undefined>) {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  for (const [key, value] of Object.entries(vars)) {
    if (value !== undefined) process.env[key] = value;
  }
}

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

describe("supabaseEnv", () => {
  it("returns the url/anon pair when both vars are set", () => {
    withEnv({
      NODE_ENV: "development",
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
    });

    expect(supabaseEnv()).toEqual({
      url: "https://example.supabase.co",
      anonKey: "anon-key",
    });
    expect(isSupabaseConfigured()).toBe(true);
  });

  it("returns null outside production when the env is missing (mock mode stays available)", () => {
    withEnv({ NODE_ENV: "development" });

    expect(supabaseEnv()).toBeNull();
    expect(isSupabaseConfigured()).toBe(false);
  });

  it("throws in production when the env is missing instead of falling back to mock", () => {
    withEnv({ NODE_ENV: "production" });

    expect(() => supabaseEnv()).toThrowError(/NEXT_PUBLIC_SUPABASE/);
    expect(() => isSupabaseConfigured()).toThrowError(/NEXT_PUBLIC_SUPABASE/);
  });
});
