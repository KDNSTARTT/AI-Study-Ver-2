// Email normalization for the self-built auth (phase 8). Supabase used to do
// this for the app; without it, a sign-up as `A@x.com` and a later sign-in as
// `a@x.com` would be two different accounts.

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
