import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import {
  AIError,
  chatJSON,
  chatText,
  extractMessageContent,
  parseJSONReply,
  sampleText,
  stripJsonFences,
} from "./chat";

// ---------- extractMessageContent ----------

describe("extractMessageContent", () => {
  it("reads choices[0].message.content", () => {
    expect(extractMessageContent({ choices: [{ message: { content: "hi" } }] })).toBe("hi");
  });

  it("returns null for anything that is not a non-empty string content", () => {
    expect(extractMessageContent(null)).toBeNull();
    expect(extractMessageContent({})).toBeNull();
    expect(extractMessageContent({ choices: [] })).toBeNull();
    expect(extractMessageContent({ choices: [{ message: { content: "" } }] })).toBeNull();
    expect(extractMessageContent({ choices: [{ message: { content: 42 } }] })).toBeNull();
  });
});

// ---------- stripJsonFences ----------

describe("stripJsonFences", () => {
  it("leaves plain JSON untouched (beyond trimming)", () => {
    expect(stripJsonFences('  {"a":1}  ')).toBe('{"a":1}');
  });

  it("strips a ```json fence", () => {
    expect(stripJsonFences('```json\n{"a":1}\n```')).toBe('{"a":1}');
  });

  it("strips a bare ``` fence", () => {
    expect(stripJsonFences('```\n{"a":1}\n```')).toBe('{"a":1}');
  });

  it("strips a fence with trailing newline", () => {
    expect(stripJsonFences('```json\n{"a":1}\n```\n')).toBe('{"a":1}');
  });
});

// ---------- parseJSONReply ----------

const numberSchema = z.object({ a: z.number() });

describe("parseJSONReply", () => {
  it("parses and validates a schema-valid reply", () => {
    const result = parseJSONReply('{"a":1}', numberSchema);
    expect(result).toEqual({ ok: true, data: { a: 1 } });
  });

  it("parses a fenced reply", () => {
    const result = parseJSONReply('```json\n{"a":1}\n```', numberSchema);
    expect(result).toEqual({ ok: true, data: { a: 1 } });
  });

  it("fails with a JSON error for non-JSON text", () => {
    const result = parseJSONReply("not json", numberSchema);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/JSON/i);
  });

  it("fails with the issue path for a schema mismatch", () => {
    const result = parseJSONReply('{"a":"wrong type"}', numberSchema);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("a");
  });
});

// ---------- sampleText ----------

function repeatedText(length: number): string {
  return Array.from({ length }, (_, i) => String.fromCharCode(97 + (i % 26))).join("");
}

describe("sampleText — 24k budget sampled across the document", () => {
  it("returns short text unchanged", () => {
    expect(sampleText("short")).toBe("short");
  });

  it("returns text at exactly the budget unchanged", () => {
    const text = repeatedText(24_000);
    expect(sampleText(text)).toBe(text);
  });

  it("samples head + middle + tail from a long document", () => {
    const text = repeatedText(30_001);
    const sampled = sampleText(text);
    // first 12k + separator + middle 6k + separator + last 6k
    expect(sampled.startsWith(text.slice(0, 12_000))).toBe(true);
    expect(sampled.endsWith(text.slice(-6_000))).toBe(true);
    expect(sampled.split("\n\n[…]\n\n").length).toBe(3);
    expect(sampled.includes(text.slice(12_000, 18_000))).toBe(true);
  });

  it("keeps the middle slice centered for an odd-length document", () => {
    const text = repeatedText(26_001);
    const sampled = sampleText(text);
    const middleStart = Math.floor((26_001 - 6_000) / 2);
    expect(sampled.includes(text.slice(middleStart, middleStart + 6_000))).toBe(true);
  });
});

// ---------- chatJSON (fetch stubbed, config from env) ----------

const ENV = {
  AI_BASE_URL: "https://api.example.com/v1",
  AI_API_KEY: "test-key",
  AI_MODEL: "test-model",
  AI_MODEL_FAST: "test-model-fast",
};

const replySchema = z.object({ answer: z.string() });

function modelReply(content: string) {
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }] }) };
}

function stubFetch(impl: (...args: unknown[]) => Promise<unknown>) {
  const fetchMock = vi.fn(impl);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("chatJSON", () => {
  beforeEach(() => {
    for (const [key, value] of Object.entries(ENV)) process.env[key] = value;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts to {base}/chat/completions in JSON mode and returns validated data", async () => {
    const fetchMock = stubFetch(async () => modelReply('{"answer":"ok"}'));

    const data = await chatJSON({
      system: "be brief",
      user: "say ok",
      schema: replySchema,
    });

    expect(data).toEqual({ answer: "ok" });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.example.com/v1/chat/completions");
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer test-key");
    const body = JSON.parse(init.body as string);
    expect(body.model).toBe("test-model");
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.messages).toEqual([
      { role: "system", content: "be brief" },
      { role: "user", content: "say ok" },
    ]);
  });

  it("uses AI_MODEL_FAST when fast is set", async () => {
    const fetchMock = stubFetch(async () => modelReply('{"answer":"ok"}'));

    await chatJSON({ system: "s", user: "u", schema: replySchema, fast: true });

    const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string);
    expect(body.model).toBe("test-model-fast");
  });

  it("repairs once when the first reply fails the schema, then succeeds", async () => {
    const fetchMock = stubFetch(async () => modelReply('{"answer":"fixed"}'));
    fetchMock.mockImplementationOnce(async () => modelReply("garbage"));

    const data = await chatJSON({ system: "s", user: "u", schema: replySchema });

    expect(data).toEqual({ answer: "fixed" });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const body = JSON.parse((fetchMock.mock.calls[1] as [string, RequestInit])[1].body as string);
    expect(body.messages).toHaveLength(4);
    expect(body.messages[2]).toEqual({ role: "assistant", content: "garbage" });
    expect(body.messages[3].role).toBe("user");
    expect(body.messages[3].content).toMatch(/schema validation/i);
  });

  it("treats an empty reply as a failed attempt and repairs once, then succeeds", async () => {
    const fetchMock = stubFetch(async () => modelReply('{"answer":"second try"}'));
    fetchMock.mockImplementationOnce(async () => modelReply(""));

    const data = await chatJSON({ system: "s", user: "u", schema: replySchema });

    expect(data).toEqual({ answer: "second try" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("throws a schema AIError after an empty reply and a failed repair", async () => {
    stubFetch(async () => modelReply(""));

    const error = await chatJSON({ system: "s", user: "u", schema: replySchema }).catch(
      (err: unknown) => err,
    );

    expect(error).toBeInstanceOf(AIError);
    expect((error as AIError).kind).toBe("schema");
  });

  it("throws a schema AIError after the single repair retry", async () => {
    stubFetch(async () => modelReply("still garbage"));

    const error = await chatJSON({ system: "s", user: "u", schema: replySchema }).catch(
      (err: unknown) => err,
    );

    expect(error).toBeInstanceOf(AIError);
    expect((error as AIError).kind).toBe("schema");
    expect((error as Error).message).toMatch(/schema validation/i);
  });

  it("does not retry an HTTP error", async () => {
    const fetchMock = stubFetch(async () => ({
      ok: false,
      status: 500,
      text: async () => JSON.stringify({ error: { message: "boom" } }),
      json: async () => ({ error: { message: "boom" } }),
    }));

    const error = await chatJSON({ system: "s", user: "u", schema: replySchema }).catch(
      (err: unknown) => err,
    );

    expect(error).toBeInstanceOf(AIError);
    expect((error as AIError).kind).toBe("request");
    expect((error as AIError).status).toBe(500);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps the provider body out of the error message", async () => {
    const fragment = "leaked-prompt-echo-DO-NOT-LOG";
    stubFetch(async () => ({
      ok: false,
      status: 500,
      text: async () => JSON.stringify({ error: { message: fragment } }),
    }));

    const error = await chatJSON({ system: "s", user: "u", schema: replySchema }).catch(
      (err: unknown) => err,
    );

    expect((error as AIError).kind).toBe("request");
    expect((error as AIError).status).toBe(500);
    expect((error as Error).message).not.toContain(fragment);
  });

  it("wraps a non-JSON provider body as a request error", async () => {
    stubFetch(async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError("unexpected token");
      },
    }));

    const error = await chatJSON({ system: "s", user: "u", schema: replySchema }).catch(
      (err: unknown) => err,
    );

    expect(error).toBeInstanceOf(AIError);
    expect((error as AIError).kind).toBe("request");
    expect((error as Error).message).toMatch(/non-JSON/i);
  });

  it("maps a timeout during the body read to a timeout AIError, not a body error", async () => {
    stubFetch(async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw Object.assign(new Error("The operation was aborted due to timeout"), {
          name: "TimeoutError",
        });
      },
    }));

    const error = await chatJSON({ system: "s", user: "u", schema: replySchema }).catch(
      (err: unknown) => err,
    );

    expect(error).toBeInstanceOf(AIError);
    expect((error as AIError).kind).toBe("timeout");
    expect((error as Error).message).toMatch(/timed out/i);
  });

  it("maps a timeout abort to a timeout AIError", async () => {
    stubFetch(async () => {
      throw Object.assign(new Error("The operation was aborted due to timeout"), {
        name: "TimeoutError",
      });
    });

    const error = await chatJSON({ system: "s", user: "u", schema: replySchema }).catch(
      (err: unknown) => err,
    );

    expect(error).toBeInstanceOf(AIError);
    expect((error as AIError).kind).toBe("timeout");
    expect((error as Error).message).toMatch(/timed out/i);
  });

  it("throws a config error naming the missing env var, without calling fetch", async () => {
    delete process.env.AI_API_KEY;
    const fetchMock = stubFetch(async () => modelReply('{"answer":"ok"}'));

    const error = await chatJSON({ system: "s", user: "u", schema: replySchema }).catch(
      (err: unknown) => err,
    );

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain("AI_API_KEY");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

// ---------- chatText (fetch stubbed, config from env) ----------

describe("chatText", () => {
  beforeEach(() => {
    for (const [key, value] of Object.entries(ENV)) process.env[key] = value;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts the conversation without JSON mode and returns the raw content", async () => {
    const fetchMock = stubFetch(async () => modelReply("Xin chào! Đây là câu trả lời."));

    const reply = await chatText({
      system: "you are a tutor",
      messages: [
        { role: "user", content: "Câu hỏi 1" },
        { role: "assistant", content: "Trả lời 1" },
        { role: "user", content: "Câu hỏi 2" },
      ],
    });

    expect(reply).toBe("Xin chào! Đây là câu trả lời.");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.example.com/v1/chat/completions");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer test-key");
    const body = JSON.parse(init.body as string);
    // Text mode must NOT request a JSON object: the tutor replies in prose.
    expect(body.response_format).toBeUndefined();
    expect(body.messages).toEqual([
      { role: "system", content: "you are a tutor" },
      { role: "user", content: "Câu hỏi 1" },
      { role: "assistant", content: "Trả lời 1" },
      { role: "user", content: "Câu hỏi 2" },
    ]);
  });

  it("uses AI_MODEL_FAST when fast is set", async () => {
    const fetchMock = stubFetch(async () => modelReply("ok"));

    await chatText({ system: "s", messages: [{ role: "user", content: "q" }], fast: true });

    const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string);
    expect(body.model).toBe("test-model-fast");
  });

  it("throws a request AIError on an empty reply (no schema retry exists in text mode)", async () => {
    stubFetch(async () => modelReply(""));

    const error = await chatText({ system: "s", messages: [{ role: "user", content: "q" }] }).catch(
      (err: unknown) => err,
    );

    expect(error).toBeInstanceOf(AIError);
    expect((error as AIError).kind).toBe("request");
  });

  it("maps a provider timeout to the timeout AIError kind", async () => {
    stubFetch(async () => {
      throw Object.assign(new Error("The operation was aborted due to timeout"), {
        name: "TimeoutError",
      });
    });

    const error = await chatText({ system: "s", messages: [{ role: "user", content: "q" }] }).catch(
      (err: unknown) => err,
    );

    expect(error).toBeInstanceOf(AIError);
    expect((error as AIError).kind).toBe("timeout");
  });

  it("maps a non-OK provider response to a request AIError", async () => {
    stubFetch(async () => ({ ok: false, status: 502, text: async () => "bad gateway" }));

    const error = await chatText({ system: "s", messages: [{ role: "user", content: "q" }] }).catch(
      (err: unknown) => err,
    );

    expect(error).toBeInstanceOf(AIError);
    expect((error as AIError).kind).toBe("request");
    expect((error as AIError).status).toBe(502);
  });
});
