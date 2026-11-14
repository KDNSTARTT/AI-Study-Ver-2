export interface D1Env {
  accountId: string;
  databaseId: string;
  apiToken: string;
}

// Raw presence probe for the three D1 vars, safe to import anywhere env is
// read (including the edge middleware, which must stay clear of the heavier
// module graph). selectProviderKind() probes with this BEFORE d1Env() because
// d1Env() throws in production when the vars are missing.
export function isD1EnvPresent(): boolean {
  return Boolean(
    process.env.CLOUDFLARE_ACCOUNT_ID &&
      process.env.CLOUDFLARE_D1_DATABASE_ID &&
      process.env.CLOUDFLARE_D1_API_TOKEN,
  );
}

// Outside production a not-fully-configured setup returns null so dev keeps
// working in mock mode; a production deploy must fail loudly instead of
// half-serving. The former "D1 mode also requires the Supabase env" rule
// ended with phase 8 Task 4: the self-built auth keeps users + sessions in
// D1, so nothing in D1 mode reads the Supabase env (removed entirely in
// Task 6).
export function d1Env(): D1Env | null {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const databaseId = process.env.CLOUDFLARE_D1_DATABASE_ID;
  const apiToken = process.env.CLOUDFLARE_D1_API_TOKEN;

  if (!accountId || !databaseId || !apiToken) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "Cloudflare D1 is not configured: CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_D1_DATABASE_ID and CLOUDFLARE_D1_API_TOKEN are required in production",
      );
    }
    return null;
  }

  return { accountId, databaseId, apiToken };
}

export interface R2Env {
  accountId: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

// R2 object storage speaks the S3-compatible API signed with an R2 Access
// Key pair (dashboard -> R2 -> Manage API Tokens) — object-level permissions
// do NOT exist on the Cloudflare REST API, so the D1 Bearer token is useless
// here (verified against the R2 docs, phase 8 plan audit P0-1). The endpoint
// reuses CLOUDFLARE_ACCOUNT_ID. Same null-in-dev/throw-in-prod contract as
// d1Env(): the factory does not call this, only the default material upload
// does, so a misconfigured deploy fails at the upload instead of at boot.
export function r2Env(): R2Env | null {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const bucket = process.env.CLOUDFLARE_R2_BUCKET;
  const accessKeyId = process.env.CLOUDFLARE_R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY;

  if (!accountId || !bucket || !accessKeyId || !secretAccessKey) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "Cloudflare R2 is not configured: CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_R2_BUCKET, CLOUDFLARE_R2_ACCESS_KEY_ID and CLOUDFLARE_R2_SECRET_ACCESS_KEY are required in production",
      );
    }
    return null;
  }

  return { accountId, bucket, accessKeyId, secretAccessKey };
}
