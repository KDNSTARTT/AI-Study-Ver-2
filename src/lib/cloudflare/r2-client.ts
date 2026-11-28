import { AwsClient } from "aws4fetch";

import type { R2Env } from "./config";

// R2 object client (phase 8 Task 5): the S3-compatible endpoint signed with
// AWS SigV4 via aws4fetch (the plan-audit P0-1 decision — the Cloudflare REST
// API has no object-level permissions, so the D1 Bearer token cannot be
// reused). Like D1Client, it takes an injectable transport and exposes typed
// HTTP errors. The app uses multipart for private uploads, authenticated GETs
// for preview storage, and short-lived presigned GETs for downloads.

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
    method: "PUT" | "DELETE" | "POST" | "GET" | "HEAD",
    key: string,
    body?: Uint8Array | string,
    contentType?: string,
    query?: Record<string, string>,
    extraHeaders?: Record<string, string>,
  ): Promise<Request> {
    const client = new AwsClient({
      accessKeyId: this.env.accessKeyId,
      secretAccessKey: this.env.secretAccessKey,
      service: "s3",
      region: "auto",
    });
    const headers = { ...extraHeaders };
    if (contentType) headers["content-type"] = contentType;
    // Uint8Array is a valid request body at runtime; the cast bridges the
    // TS 5.9 ArrayBufferLike variance against the DOM BodyInit type.
    const requestBody = body as BodyInit | undefined;
    const url = new URL(key ? this.endpoint(key) : this.endpoint("").slice(0, -1));
    for (const [name, value] of Object.entries(query ?? {})) url.searchParams.set(name, value);
    // Pass the body explicitly. aws4fetch extracts it from a Request only
    // when a content type is present, which an UploadPart need not send.
    return client.sign(url, {
      method, headers, body: requestBody,
      signal: query || method === "HEAD" ? AbortSignal.timeout(30_000) : undefined,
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

  private async checked(response: Response, operation: string): Promise<void> {
    if (!response.ok) {
      throw new R2Error(`R2 ${operation} failed with HTTP status ${response.status}`, {
        status: response.status, body: await response.text(),
      });
    }
  }

  async get(key: string, signal = AbortSignal.timeout(30_000)): Promise<Response | null> {
    const request = await this.signed("GET", key);
    const response = await this.transport(new Request(request, { signal }));
    if (response.status === 404) {
      await response.body?.cancel();
      return null;
    }
    await this.checked(response, "read");
    return response;
  }

  async objectSize(key: string): Promise<number | null> {
    const response = await this.transport(await this.signed("HEAD", key));
    if (response.status === 404) {
      // HEAD has no error body. Check the bucket so a wrong bucket cannot
      // turn an ambiguous 404 into a zero-byte allocation.
      await this.checked(await this.transport(await this.signed("HEAD", "")), "bucket check");
      return null;
    }
    await this.checked(response, "metadata lookup");
    const length = response.headers.get("content-length");
    const bytes = Number(length);
    if (!length || !/^\d+$/.test(length) || !Number.isSafeInteger(bytes)) {
      throw new R2Error("R2 metadata response has no valid content length");
    }
    return bytes;
  }

  async beginUpload(key: string, contentType: string): Promise<string> {
    const response = await this.transport(await this.signed("POST", key, undefined, contentType, { uploads: "" }));
    await this.checked(response, "multipart initiation");
    const id = (await response.text()).match(/<UploadId>([^<]+)<\/UploadId>/)?.[1];
    if (!id) throw new R2Error("R2 multipart initiation did not return an upload ID");
    return id;
  }

  async completeUpload(key: string, uploadId: string, bytes: Uint8Array): Promise<void> {
    // A single final part can be smaller than the usual 5 MiB minimum.
    const part = await this.transport(await this.signed("PUT", key, bytes, undefined, { uploadId, partNumber: "1" }));
    await this.checked(part, "multipart part upload");
    const etag = part.headers.get("etag");
    if (!etag || !/^"?[\da-f]+(?:")?$/i.test(etag)) throw new R2Error("R2 multipart part did not return a valid ETag");
    const body = `<CompleteMultipartUpload><Part><PartNumber>1</PartNumber><ETag>${etag}</ETag></Part></CompleteMultipartUpload>`;
    const response = await this.transport(await this.signed(
      "POST", key, body, "application/xml", { uploadId }, { "if-none-match": "*" },
    ));
    await this.checked(response, "multipart completion");
    // S3 can return an embedded error after starting a 200 response.
    if (!/<CompleteMultipartUploadResult(?:\s|>)/.test(await response.text())) {
      throw new R2Error("R2 did not confirm multipart completion");
    }
  }

  async abortUpload(key: string, uploadId: string): Promise<void> {
    const query = { uploadId };
    const abort = await this.transport(await this.signed("DELETE", key, undefined, undefined, query));
    if (!abort.ok && (abort.status !== 404 || !/<Code>NoSuchUpload<\/Code>/.test(await abort.text()))) {
      throw new R2Error(`R2 multipart abort failed with HTTP status ${abort.status}`, { status: abort.status });
    }
    // NoSuchUpload is the terminal fence. R2 removes the upload ID atomically
    // with completing or aborting it, so a pending completion cannot pass it.
    const parts = await this.transport(await this.signed("GET", key, undefined, undefined, { ...query, "max-parts": "1" }));
    if (parts.status !== 404 || !/<Code>NoSuchUpload<\/Code>/.test(await parts.text())) {
      throw new R2Error("R2 multipart upload is not confirmed closed", { status: parts.status });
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
