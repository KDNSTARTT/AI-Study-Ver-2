import { describe, expect, it } from "vitest";

import { D1Client, D1Error, type D1Transport } from "./d1-client";

const ENV = { accountId: "acct-1", databaseId: "db-1", apiToken: "tok-1" };
const QUERY_URL =
  "https://api.cloudflare.com/client/v4/accounts/acct-1/d1/database/db-1/query";

function okResponse(payload: unknown) {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function envelope(results: unknown[]) {
  return {
    result: [{ results, success: true, meta: {} }],
    success: true,
    errors: [],
    messages: [],
  };
}

async function caught(promise: Promise<unknown>): Promise<unknown> {
  try {
    return await promise;
  } catch (error) {
    return error;
  }
}

describe("D1Client.query", () => {
  it("POSTs one statement with bound params and unwraps result[0].results", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const transport: D1Transport = async (url, init) => {
      calls.push({ url, init });
      return okResponse(envelope([{ id: 1, name: "Toán" }]));
    };

    const rows = await new D1Client(ENV, transport).query(
      "SELECT * FROM courses WHERE user_id = ?",
      ["u1"],
    );

    expect(rows).toEqual([{ id: 1, name: "Toán" }]);
    expect(calls).toEqual([
      {
        url: QUERY_URL,
        init: {
          method: "POST",
          headers: {
            Authorization: "Bearer tok-1",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            sql: "SELECT * FROM courses WHERE user_id = ?",
            params: ["u1"],
          }),
        },
      },
    ]);
  });

  it("returns an empty array when the statement returns no rows", async () => {
    const transport: D1Transport = async () => okResponse(envelope([]));

    const rows = await new D1Client(ENV, transport).query("SELECT 1 WHERE 0");

    expect(rows).toEqual([]);
  });

  it("returns an empty array when the envelope carries no result entries", async () => {
    const transport: D1Transport = async () =>
      okResponse({ result: [], success: true, errors: [], messages: [] });

    const rows = await new D1Client(ENV, transport).query("SELECT 1");

    expect(rows).toEqual([]);
  });

  it("maps a non-ok HTTP response to a D1Error with the status, body and API error detail", async () => {
    const transport: D1Transport = async () =>
      new Response(
        JSON.stringify({
          success: false,
          errors: [{ code: 7501, message: "no such table: courses" }],
        }),
        { status: 400 },
      );

    const error = await caught(new D1Client(ENV, transport).query("SELECT 1"));

    expect(error).toBeInstanceOf(D1Error);
    expect((error as D1Error).status).toBe(400);
    expect((error as D1Error).message).toMatch(/400/);
    expect((error as D1Error).message).toMatch(/no such table: courses/);
    expect((error as D1Error).body).toContain("no such table");
  });

  it("keeps a usable D1Error message when a non-ok body is not JSON", async () => {
    const transport: D1Transport = async () =>
      new Response("gateway garbage", { status: 502 });

    const error = await caught(new D1Client(ENV, transport).query("SELECT 1"));

    expect(error).toBeInstanceOf(D1Error);
    expect((error as D1Error).status).toBe(502);
    expect((error as D1Error).message).toMatch(/502/);
    expect((error as D1Error).body).toContain("gateway garbage");
  });

  it("maps an HTTP 200 envelope failure to a D1Error carrying the API error message", async () => {
    const transport: D1Transport = async () =>
      okResponse({
        result: [],
        success: false,
        errors: [{ code: 7501, message: "no such table: courses" }],
        messages: [],
      });

    const error = await caught(
      new D1Client(ENV, transport).query("SELECT * FROM courses"),
    );

    expect(error).toBeInstanceOf(D1Error);
    expect((error as D1Error).message).toMatch(/no such table: courses/);
  });

  it("maps an HTTP 200 with a malformed JSON body to a D1Error", async () => {
    const transport: D1Transport = async () =>
      new Response("gateway garbage", { status: 200 });

    const error = await caught(new D1Client(ENV, transport).query("SELECT 1"));

    expect(error).toBeInstanceOf(D1Error);
    expect((error as D1Error).status).toBe(200);
    expect((error as D1Error).message).toMatch(/JSON/i);
  });

  it("wraps a network failure in a D1Error", async () => {
    const transport: D1Transport = async () => {
      throw new TypeError("fetch failed");
    };

    const error = await caught(new D1Client(ENV, transport).query("SELECT 1"));

    expect(error).toBeInstanceOf(D1Error);
    expect((error as D1Error).cause).toMatchObject({ message: "fetch failed" });
  });
});
