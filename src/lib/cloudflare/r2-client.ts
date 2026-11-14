import { AwsClient } from "aws4fetch";

import type { R2Env } from "./config";

// R2 object client (phase 8 Task 5): the S3-compatible endpoint signed with
// AWS SigV4 via aws4fetch (the plan-audit P0-1 decision — the Cloudflare REST
// API has no object-level permissions, so the D1 Bearer token cannot be
// reused). Mirrors the D1Client shape: one injectable transport, one typed
// error, exactly one HTTP request per call. The app PUTs material files and —
// since phase 9c, the deliberate read-path exception — hands short-lived
// presigned GET URLs to the browser for library previews and downloads.

export type R2Transport = (request: Request) => Promise<Response>;

export class R2Error extends Error {
  readonly status?: number;
  readonly body?: string;

  constructor(message: string, options?: ErrorOptions & { status?: number; body?: string }) {
    super(message, options);
    this.name = "R2Error";
    if (options?.status !== undefined) this.status = options.status;
    if (options?.body !== undefined) this.body = options.body;
  }
}

export class R2Client {
  constructor(
    private readonly env: R2Env,
    private readonly transport: R2Transport = fetch,
  ) {}

  // Key segments are percent-encoded individually so the "/" separators of
  // the `${userId}/${materialId}.${type}` layout survive; keys are built from
  // uuids and file types, so this is defense, not a hot path.
  private endpoint(key: string): string {
    const encodedKey = key.split("/").map(encodeURIComponent).join("/");
    return `https://${this.env.accountId}.r2.cloudflarestorage.com/${this.env.bucket}/${encodedKey}`;
  }

  private async signed(
    method: "PUT" | "DELETE",
    key: string,
    body?: Uint8Array,
    contentType?: string,
  ): Promise<Request> {
    const client = new AwsClient({
      accessKeyId: this.env.accessKeyId,
      secretAccessKey: this.env.secretAccessKey,
      service: "s3",
      region: "auto",
    });
    const headers: Record<string, string> = {};
    if (contentType) headers["content-type"] = contentType;
    // Uint8Array is a valid request body at runtime; the cast bridges the
    // TS 5.9 ArrayBufferLike variance against the DOM BodyInit type.
    const requestBody = body as BodyInit | undefined;
    return client.sign(new Request(this.endpoint(key), { method, headers, body: requestBody }), {
      aws: { signQuery: false },
    });
  }

  async put(key: string, fileBytes: Uint8Array, contentType: string): Promise<void> {
    const request = await this.signed("PUT", key, fileBytes, contentType);
    let response: Response;
    try {
      response = await this.transport(request);
    } catch (cause) {
      throw new R2Error("R2 request failed before a response was received", { cause });
    }
    if (!response.ok) {
      const body = await response.text();
      throw new R2Error(`R2 upload failed with HTTP status ${response.status}`, {
        status: response.status,
        body,
      });
    }
  }

  async delete(key: string): Promise<void> {
    const request = await this.signed("DELETE", key);
    let response: Response;
    try {
      response = await this.transport(request);
    } catch (cause) {
      throw new R2Error("R2 request failed before a response was received", { cause });
    }
    // S3 DELETE is idempotent (204 even for a missing object), so any non-ok
    // status is a real failure.
    if (!response.ok) {
      const body = await response.text();
      throw new R2Error(`R2 delete failed with HTTP status ${response.status}`, {
        status: response.status,
        body,
      });
    }
  }

  /**
   * The phase 9c read path: signs a GET URL with `signQuery: true` so the
   * browser can fetch the object directly from R2 without any server proxy
   * and without leaking the secret into the URL (only the signature rides
   * along). `X-Amz-Expires` must sit in the URL BEFORE signing — aws4fetch
   * only sets its own 86400 default when the param is absent. `attachment`
   * pins response-content-disposition into the signed query so a download
   * saves the file instead of rendering it; `inline` (the preview iframe)
   * leaves the disposition alone so the stored content-type rules.
   */
  async presignedGetUrl(
    key: string,
    options: { expiresInSeconds: number; disposition?: "inline" | "attachment"; filename?: string },
  ): Promise<string> {
    const url = new URL(this.endpoint(key));
    url.searchParams.set("X-Amz-Expires", String(options.expiresInSeconds));
    if (options.disposition === "attachment") {
      // ASCII filename only: non-ASCII characters would need RFC 5987
      // filename* encoding, which the S3 query-param flavor does not accept.
      url.searchParams.set(
        "response-content-disposition",
        `attachment; filename="${options.filename ?? "file"}"`,
      );
    }
    const client = new AwsClient({
      accessKeyId: this.env.accessKeyId,
      secretAccessKey: this.env.secretAccessKey,
      service: "s3",
      region: "auto",
    });
    const signed = await client.sign(new Request(url, { method: "GET" }), {
      aws: { signQuery: true },
    });
    return signed.url.toString();
  }
}
