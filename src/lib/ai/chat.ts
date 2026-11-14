// The single place the app talks to an AI provider. One OpenAI-compatible
// POST {base}/chat/completions, JSON-mode output, 60s timeout, and at most one
// repair retry when the reply fails its zod schema. Nothing outside src/lib/ai
// may call the provider (see docs/architecture.md, AI Gateway).

import type { z } from "zod";

import { getAIConfig, type AIConfig } from "./config";

const TIMEOUT_MS = 60_000;
/** 1 initial call + at most 1 repair retry. */
const MAX_ATTEMPTS = 2;

export type AIErrorKind = "request" | "timeout" | "schema";

export class AIError extends Error {
  readonly kind: AIErrorKind;
  readonly status?: number;

  constructor(kind: AIErrorKind, message: string, status?: number) {
    super(message);
    this.name = "AIError";
    this.kind = kind;
    this.status = status;
  }
}

interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

// ---------- pure helpers (unit-tested) ----------

/** Reads choices[0].message.content from a chat/completions response body. */
export function extractMessageContent(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null) return null;
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return null;
  const message = (choices[0] as { message?: unknown }).message;
  if (typeof message !== "object" || message === null) return null;
  const content = (message as { content?: unknown }).content;
  return typeof content === "string" && content.length > 0 ? content : null;
}

/** Strips a wrapping markdown code fence ("```json ... ```") if present. */
export function stripJsonFences(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith("```")) return trimmed;
  return trimmed
    .replace(/^```[a-zA-Z0-9_-]*\s*/, "")
    .replace(/```\s*$/, "")
    .trim();
}

export type ParseOutcome<T> = { ok: true; data: T } | { ok: false; error: string };

/** Parses a model reply as JSON and validates it against the schema. */
export function parseJSONReply<S extends z.ZodType>(
  content: string,
  schema: S,
): ParseOutcome<z.output<S>> {
  let raw: unknown;
  try {
    raw = JSON.parse(stripJsonFences(content));
  } catch {
    return { ok: false, error: "reply is not valid JSON" };
  }
  const result = schema.safeParse(raw);
  if (!result.success) return { ok: false, error: summarizeIssues(result.error) };
  return { ok: true, data: result.data };
}

/**
 * Caps long text to a 24,000-character budget sampled across the document:
 * first 12k + middle 6k + last 6k, so end-of-chapter content is seen too.
 * Text at or under the budget passes through unchanged.
 */
const SAMPLE_HEAD = 12_000;
const SAMPLE_MIDDLE = 6_000;
const SAMPLE_TAIL = 6_000;
const SAMPLE_BUDGET = SAMPLE_HEAD + SAMPLE_MIDDLE + SAMPLE_TAIL;
const SAMPLE_SEPARATOR = "\n\n[…]\n\n";

export function sampleText(text: string): string {
  if (text.length <= SAMPLE_BUDGET) return text;
  const head = text.slice(0, SAMPLE_HEAD);
  const middleStart = Math.floor((text.length - SAMPLE_MIDDLE) / 2);
  const middle = text.slice(middleStart, middleStart + SAMPLE_MIDDLE);
  const tail = text.slice(-SAMPLE_TAIL);
  return [head, middle, tail].join(SAMPLE_SEPARATOR);
}

function summarizeIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, 5)
    .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
    .join("; ");
}

function repairPrompt(error: string): string {
  return `Your previous reply failed schema validation: ${error}. Reply again with ONLY the corrected JSON.`;
}

// ---------- the gateway call ----------

export interface ChatJSONOptions<S extends z.ZodType> {
  system: string;
  user: string;
  schema: S;
  /** Use the light model (AI_MODEL_FAST) for cheap tasks. */
  fast?: boolean;
}

export async function chatJSON<S extends z.ZodType>(options: ChatJSONOptions<S>): Promise<z.output<S>> {
  const config = getAIConfig();
  const model = options.fast ? config.modelFast : config.model;
  const messages: ChatMessage[] = [
    { role: "system", content: options.system },
    { role: "user", content: options.user },
  ];

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const content = await request(model, messages, config, true);
    const parsed = parseJSONReply(content, options.schema);
    if (parsed.ok) return parsed.data;
    if (attempt === MAX_ATTEMPTS) {
      throw new AIError("schema", `AI output failed schema validation after repair retry: ${parsed.error}`);
    }
    messages.push(
      { role: "assistant", content },
      { role: "user", content: repairPrompt(parsed.error) },
    );
  }

  throw new AIError("schema", "unreachable: retry loop exited without a result");
}

export interface ChatTextTurn {
  role: "user" | "assistant";
  content: string;
}

export interface ChatTextOptions {
  system: string;
  /** The conversation so far, oldest first; the last entry is the new user turn. */
  messages: ChatTextTurn[];
  /** Use the light model (AI_MODEL_FAST) for cheap tasks. */
  fast?: boolean;
}

/**
 * Free-form text mode (the AI Tutor): one gateway call, no JSON mode and no
 * schema retry — the reply is the model's prose, or an AIError mapped like
 * every other gateway failure.
 */
export async function chatText(options: ChatTextOptions): Promise<string> {
  const config = getAIConfig();
  const model = options.fast ? config.modelFast : config.model;
  const messages: ChatMessage[] = [
    { role: "system", content: options.system },
    ...options.messages.map((turn): ChatMessage => ({ role: turn.role, content: turn.content })),
  ];
  const content = await request(model, messages, config, false);
  if (!content) {
    throw new AIError("request", "AI provider returned an empty reply");
  }
  return content;
}

async function request(
  model: string,
  messages: ChatMessage[],
  config: AIConfig,
  jsonMode: boolean,
): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        // JSON mode is a request the provider may honor; text mode (tutor)
        // omits it so the reply stays prose.
        ...(jsonMode ? { response_format: { type: "json_object" as const } } : {}),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new AIError("timeout", `AI request timed out after ${TIMEOUT_MS / 1000}s`);
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new AIError("request", `AI request failed: ${message}`);
  }

  if (!response.ok) {
    // The provider body can echo prompt fragments into server logs; the status
    // code is all the caller needs to classify the failure.
    throw new AIError("request", `AI provider returned ${response.status}`, response.status);
  }

  const payload: unknown = await response.json().catch((error: unknown) => {
    // A slow provider can trip the timeout while the body is still streaming;
    // that abort must surface as a timeout, not as a malformed-body error.
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new AIError("timeout", `AI request timed out after ${TIMEOUT_MS / 1000}s`);
    }
    throw new AIError("request", "AI provider returned a non-JSON body");
  });

  // An empty reply is a transient provider failure; feed it to the repair
  // retry as a failed attempt ("reply is not valid JSON") instead of dying.
  const content = extractMessageContent(payload) ?? "";
  return content;
}
