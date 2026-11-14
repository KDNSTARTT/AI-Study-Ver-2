// Email transport over the Resend HTTP API (phase 9a). The AI-gateway taste:
// plain fetch, no SDK; one small module owns the transport, the from-address
// and the origin contract for links inside emails. Env vars are validated at
// call time so builds and test runs never need real credentials. Errors are
// typed (config | request | rejected) and never echo the API key: the key
// lives only in the request header and is never serialized into a message.

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/**
 * Dev-only delivery fallback notice: when the provider cannot deliver (the
 * Resend sandbox only delivers to the account owner's address, missing env,
 * offline), development prints the rendered body — it already carries the
 * OTP code or the reset link — so sign-up and password reset stay verifiable
 * locally instead of failing hard. Production never falls back; the caller
 * maps the failure to email_failed.
 */
export function devDeliveryFallbackNotice(message: EmailMessage): string {
  return [
    "[email] DEV FALLBACK — the provider did not deliver this message; printing it instead:",
    `to: ${message.to}`,
    `subject: ${message.subject}`,
    "--- body ---",
    message.text,
    "------------",
  ].join("\n");
}

export type EmailErrorKind = "config" | "request" | "rejected";

export class EmailError extends Error {
  readonly kind: EmailErrorKind;
  /** HTTP status for "rejected" answers from Resend. */
  readonly status?: number;

  constructor(kind: EmailErrorKind, message: string, status?: number) {
    super(message);
    this.name = "EmailError";
    this.kind = kind;
    this.status = status;
  }
}

export type EmailEnv = Record<string, string | undefined>;

export interface EmailConfig {
  apiKey: string;
  from: string;
}

/** Resolved at call time (the getAIConfig pattern): builds stay key-free. */
export function resolveEmailConfig(env: EmailEnv = process.env): EmailConfig {
  const apiKey = (env.RESEND_API_KEY ?? "").trim();
  const from = (env.EMAIL_FROM ?? "").trim();

  const missing: string[] = [];
  if (!apiKey) missing.push("RESEND_API_KEY");
  if (!from) missing.push("EMAIL_FROM");
  if (missing.length > 0) {
    throw new EmailError("config", `email is not configured, missing env vars: ${missing.join(", ")}`);
  }
  return { apiKey, from };
}

export interface AppOriginInput {
  isProduction: boolean;
  /** APP_BASE_URL; empty means unset. */
  appBaseUrl: string;
  /** The request's own origin (dev fallback; never trusted in production). */
  requestOrigin: string;
}

/**
 * Links inside emails cannot be relative and must never derive from the
 * client-controlled Host header. Production requires APP_BASE_URL; dev falls
 * back to the request origin (the old authOrigin contract, phase 9a Task 1).
 */
export function resolveAppOrigin(input: AppOriginInput): string {
  const base = input.appBaseUrl.trim().replace(/\/+$/, "");
  if (base) return base;
  if (input.isProduction) {
    throw new EmailError(
      "config",
      "APP_BASE_URL is required in production: email links must be absolute and cannot derive from the Host header",
    );
  }
  const origin = input.requestOrigin.trim().replace(/\/+$/, "");
  if (!origin) {
    throw new EmailError(
      "config",
      "cannot determine the email link origin: set APP_BASE_URL (dev falls back to the request origin)",
    );
  }
  return origin;
}

export interface ResendTransportConfig {
  apiKey: string;
  from: string;
  /** Test seam; the real one posts to https://api.resend.com/emails. */
  fetchImpl?: typeof fetch;
  endpoint?: string;
}

export interface EmailTransport {
  send(message: EmailMessage): Promise<void>;
}

export function createResendTransport(config: ResendTransportConfig): EmailTransport {
  const fetchImpl = config.fetchImpl ?? fetch;
  const endpoint = config.endpoint ?? "https://api.resend.com/emails";

  return {
    async send(message: EmailMessage): Promise<void> {
      let response: Response;
      try {
        response = await fetchImpl(endpoint, {
          method: "POST",
          headers: {
            authorization: `Bearer ${config.apiKey}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            from: config.from,
            to: message.to,
            subject: message.subject,
            html: message.html,
            text: message.text,
          }),
          signal: AbortSignal.timeout(15_000),
        });
      } catch (err) {
        // Network/timeout: the underlying message never carries the key.
        throw new EmailError("request", `email request failed: ${err instanceof Error ? err.message : "unknown error"}`);
      }

      if (!response.ok) {
        const detail = (await response.text().catch(() => "")).slice(0, 300);
        throw new EmailError(
          "rejected",
          `the email provider rejected the message (HTTP ${response.status})${detail ? `: ${detail}` : ""}`,
          response.status,
        );
      }
    },
  };
}
