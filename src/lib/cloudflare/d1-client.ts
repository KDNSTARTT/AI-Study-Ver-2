import type { D1Env } from "./config";

// Client for the D1 REST API over HTTP (the trial runs on Node hosting, not
// Workers, so there is no native binding). Verified against the D1 REST API
// reference (2026-10-25): the /query endpoint accepts `{sql, params}` where
// `sql` may contain several semicolon-joined statements executed as a batch,
// and a separate `batch: [{sql, params}]` form exists for distinct statements;
// a single `params` array binds to the single-statement form. A SQL
// execution error arrives as a non-ok HTTP status carrying the standard
// envelope (verified live 2026-10-25: HTTP 400); the docs also allow an
// HTTP 200 envelope with `success: false`, so both map to the one D1Error
// type, with the API's errors[].message surfaced in the Error message.

export type D1Transport = (url: string, init: RequestInit) => Promise<Response>;

export interface D1Statement {
  sql: string;
  params: readonly unknown[];
}

export class D1Error extends Error {
  readonly status?: number;
  readonly body?: string;

  constructor(
    message: string,
    options?: ErrorOptions & { status?: number; body?: string },
  ) {
    super(message, options);
    this.name = "D1Error";
    if (options?.status !== undefined) this.status = options.status;
    if (options?.body !== undefined) this.body = options.body;
  }
}

interface D1ResponseInfo {
  code?: number;
  message?: string;
}

interface D1ResponseEnvelope {
  result?: Array<{ results?: unknown[]; success?: boolean; meta?: unknown }>;
  success?: boolean;
  errors?: D1ResponseInfo[];
  messages?: D1ResponseInfo[];
}

// Cloudflare API error bodies carry the useful detail in errors[].message;
// surface it in the Error message (verified live 2026-10-25: SQL execution
// failures arrive as HTTP 400 with the standard envelope). Unparseable bodies
// leave the message at the status alone.
function apiErrorDetail(body: string): string {
  try {
    const parsed = JSON.parse(body) as { errors?: D1ResponseInfo[] };
    const detail = (parsed.errors ?? [])
      .map((info) => info.message)
      .filter((message): message is string => Boolean(message))
      .join("; ");
    return detail ? `: ${detail}` : "";
  } catch {
    return "";
  }
}

export class D1Client {
  constructor(
    private readonly env: D1Env,
    private readonly transport: D1Transport = fetch,
  ) {}

  async query<T = Record<string, unknown>>(
    sql: string,
    params: readonly unknown[] = [],
  ): Promise<T[]> {
    const result = await this.execute({ sql, params });
    return (result[0]?.results as T[] | undefined) ?? [];
  }

  async batch(statements: readonly D1Statement[]): Promise<unknown[][]> {
    const result = await this.execute({ batch: statements });
    if (result.length !== statements.length || result.some((entry) => entry.success === false)) {
      throw new D1Error("D1 returned an incomplete or failed batch result");
    }
    return result.map((entry) => entry.results ?? []);
  }

  private async execute(body: D1Statement | { batch: readonly D1Statement[] }) {
    const url = `https://api.cloudflare.com/client/v4/accounts/${this.env.accountId}/d1/database/${this.env.databaseId}/query`;

    let response: Response;
    try {
      response = await this.transport(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.env.apiToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
    } catch (cause) {
      throw new D1Error("D1 request failed before a response was received", {
        cause,
      });
    }

    if (!response.ok) {
      const body = await response.text();
      throw new D1Error(
        `D1 query failed with HTTP status ${response.status}${apiErrorDetail(body)}`,
        { status: response.status, body },
      );
    }

    let payload: D1ResponseEnvelope;
    try {
      payload = (await response.json()) as D1ResponseEnvelope;
    } catch (cause) {
      throw new D1Error(
        `D1 returned HTTP ${response.status} with an invalid JSON body`,
        { cause, status: response.status },
      );
    }
    if (!payload.success) {
      const detail = (payload.errors ?? [])
        .map((info) => info.message)
        .filter((message): message is string => Boolean(message))
        .join("; ");
      throw new D1Error(
        detail
          ? `D1 query failed: ${detail}`
          : "D1 query failed without an error message",
      );
    }

    return payload.result ?? [];
  }
}
