import { afterEach, describe, expect, it } from "vitest";

import { d1Env, isD1EnvPresent, r2Env } from "./config";

// d1Env/r2Env read process.env at call time; every test mutates a fresh copy
// and afterEach restores the original so other suites are untouched.
const ORIGINAL_ENV = { ...process.env };

const D1_VARS = {
  CLOUDFLARE_ACCOUNT_ID: "account-id",
  CLOUDFLARE_D1_DATABASE_ID: "database-id",
  CLOUDFLARE_D1_API_TOKEN: "api-token",
};

const R2_VARS = {
  CLOUDFLARE_R2_BUCKET: "materials",
  CLOUDFLARE_R2_ACCESS_KEY_ID: "r2-key-id",
  CLOUDFLARE_R2_SECRET_ACCESS_KEY: "r2-secret",
};

function withEnv(vars: Record<string, string | undefined>) {
  delete process.env.CLOUDFLARE_ACCOUNT_ID;
  delete process.env.CLOUDFLARE_D1_DATABASE_ID;
  delete process.env.CLOUDFLARE_D1_API_TOKEN;
  delete process.env.CLOUDFLARE_R2_BUCKET;
  delete process.env.CLOUDFLARE_R2_ACCESS_KEY_ID;
  delete process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY;
  for (const [key, value] of Object.entries(vars)) {
    if (value !== undefined) process.env[key] = value;
  }
}

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

describe("isD1EnvPresent", () => {
  it("answers true only when all three D1 vars are set", () => {
    withEnv({ NODE_ENV: "development", ...D1_VARS });
    expect(isD1EnvPresent()).toBe(true);

    withEnv({
      NODE_ENV: "development",
      CLOUDFLARE_ACCOUNT_ID: "account-id",
      CLOUDFLARE_D1_DATABASE_ID: "database-id",
    });
    expect(isD1EnvPresent()).toBe(false); // partial D1 vars never select D1

    withEnv({ NODE_ENV: "development" });
    expect(isD1EnvPresent()).toBe(false);
  });
});

describe("d1Env", () => {
  it("returns the D1 env outside production when the D1 vars are set", () => {
    withEnv({ NODE_ENV: "development", ...D1_VARS });

    expect(d1Env()).toEqual({
      accountId: "account-id",
      databaseId: "database-id",
      apiToken: "api-token",
    });
  });

  it("returns null outside production when no vars are set at all", () => {
    withEnv({ NODE_ENV: "development" });

    expect(d1Env()).toBeNull();
  });

  it("returns null outside production when only some D1 vars are set", () => {
    withEnv({
      NODE_ENV: "development",
      CLOUDFLARE_ACCOUNT_ID: "account-id",
    });

    expect(d1Env()).toBeNull();
  });

  it("throws in production when the D1 vars are missing", () => {
    withEnv({ NODE_ENV: "production" });

    expect(() => d1Env()).toThrowError(/Cloudflare D1/);
  });

  it("throws in production when no vars are set at all", () => {
    withEnv({ NODE_ENV: "production" });

    expect(() => d1Env()).toThrowError(/CLOUDFLARE_D1_DATABASE_ID/);
  });

  it("returns the D1 env in production with only the D1 vars", () => {
    withEnv({ NODE_ENV: "production", ...D1_VARS });

    expect(d1Env()).toEqual({
      accountId: "account-id",
      databaseId: "database-id",
      apiToken: "api-token",
    });
  });
});

describe("r2Env", () => {
  it("returns the R2 env in dev when the account, bucket and key pair are set", () => {
    withEnv({ NODE_ENV: "development", ...D1_VARS, ...R2_VARS });

    expect(r2Env()).toEqual({
      accountId: "account-id",
      bucket: "materials",
      accessKeyId: "r2-key-id",
      secretAccessKey: "r2-secret",
    });
  });

  it("returns null outside production when the R2 vars are missing", () => {
    withEnv({ NODE_ENV: "development", ...D1_VARS });

    expect(r2Env()).toBeNull();
  });

  it("returns null outside production when only some R2 vars are set", () => {
    withEnv({
      NODE_ENV: "development",
      ...D1_VARS,
      CLOUDFLARE_R2_BUCKET: "materials",
    });

    expect(r2Env()).toBeNull();
  });

  it("throws in production when the R2 vars are missing", () => {
    withEnv({ NODE_ENV: "production", ...D1_VARS });

    expect(() => r2Env()).toThrowError(/CLOUDFLARE_R2_BUCKET/);
  });

  it("throws in production when the account id is missing (the endpoint needs it)", () => {
    withEnv({
      NODE_ENV: "production",
      CLOUDFLARE_D1_DATABASE_ID: "database-id",
      ...R2_VARS,
    });

    expect(() => r2Env()).toThrowError(/CLOUDFLARE_ACCOUNT_ID/);
  });
});
