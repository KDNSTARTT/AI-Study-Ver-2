// Test support: adapts an in-memory better-sqlite3 database to the D1Transport
// interface, so provider tests run their real SQL through the real D1Client
// (HTTP envelope wrap and unwrap included) against the real SQLite engine.
// Imported by test files only; never by app code.
import Database from "better-sqlite3";
import { readFileSync } from "node:fs";
import { fileURLToPath, URL as NodeURL } from "node:url";

import type { D1Transport } from "./d1-client";

export const SCHEMA_PATH = fileURLToPath(
  new NodeURL("../../../cloudflare/d1/schema.sql", import.meta.url),
);

export function createTestDb(schema = readFileSync(SCHEMA_PATH, "utf8")): Database.Database {
  const db = new Database(":memory:");
  // D1 enforces foreign keys by default; mirror that so probes behave like
  // production (same setting the schema test uses).
  db.pragma("foreign_keys = on");
  db.exec(schema);
  return db;
}

interface D1RequestBody {
  sql: string;
  params: unknown[];
}

// D1's documented cap ("Maximum bound parameters per query | 100"). Plain
// better-sqlite3 allows far more, so without this mirror a bulk insert that
// dies in production passes the suite — which is exactly how the flashcard
// deck insert shipped broken (40 cards x 8 params = 320).
export const D1_MAX_BOUND_PARAMS = 100;

export function sqliteTransport(db: Database.Database): D1Transport {
  return async (_url, init) => {
    const body = JSON.parse(String(init.body)) as D1RequestBody | { batch: D1RequestBody[] };
    // Real D1 (verified live 2026-10-25) answers a failing statement with
    // HTTP 400 + the standard envelope; mirror that so provider tests
    // exercise the same D1Error path production hits.
    try {
      const execute = ({ sql, params }: D1RequestBody) => {
        if (params.length > D1_MAX_BOUND_PARAMS) {
          throw new Error(`too many SQL variables at offset ${D1_MAX_BOUND_PARAMS}: SQLITE_ERROR`);
        }
        const statement = db.prepare(sql);
        return statement.reader ? statement.all(...(params as never[])) : (statement.run(...(params as never[])), []);
      };
      const results = "batch" in body
        ? db.transaction(() => body.batch.map(execute))()
        : [execute(body)];
      return okEnvelope(results);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      return new Response(
        JSON.stringify({
          result: null,
          success: false,
          errors: [{ code: 7500, message }],
          messages: [],
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    }
  };
}

function okEnvelope(results: unknown[][]): Response {
  return new Response(
    JSON.stringify({
      result: results.map((rows) => ({ results: rows, success: true, meta: {} })),
      success: true,
      errors: [],
      messages: [],
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}
