import { describe, expect, it } from "vitest";

import { R2Client, R2Error } from "./r2-client";

const ENV = {
  accountId: "acct123",
  bucket: "materials",
  accessKeyId: "ak-id",
  secretAccessKey: "sk-secret",
};

function capturingTransport(status = 200, body = "") {
  const requests: Request[] = [];
  const transport = async (request: Request) => {
    requests.push(request);
    // A 204 response may not carry a body per the fetch spec.
    return new Response(status === 204 ? null : body, { status });
  };
  return { requests, transport };
}

describe("R2Client", () => {
  it("PUTs to the account-bucket-object endpoint with SigV4 auth headers", async () => {
    const { requests, transport } = capturingTransport();
    const client = new R2Client(ENV, transport);

    await client.put("user-1/mat-9.pdf", new Uint8Array([1, 2, 3]), "application/pdf");

    expect(requests).toHaveLength(1);
    const request = requests[0];
    expect(request.method).toBe("PUT");
    expect(request.url).toBe(
      "https://acct123.r2.cloudflarestorage.com/materials/user-1/mat-9.pdf",
    );
    expect(request.headers.get("authorization")).toMatch(/^AWS4-HMAC-SHA256 /);
    expect(request.headers.get("authorization")).toContain("Credential=ak-id/");
    expect(request.headers.get("x-amz-content-sha256")).toBeTruthy();
    expect(request.headers.get("x-amz-date")).toBeTruthy();
    expect(request.headers.get("content-type")).toBe("application/pdf");
    const sent = new Uint8Array(await request.arrayBuffer());
    expect([...sent]).toEqual([1, 2, 3]);
  });

  it("signs the secret into the signature, never the headers or URL", async () => {
    const { requests, transport } = capturingTransport();
    const client = new R2Client(ENV, transport);

    await client.put("k", new Uint8Array([1]), "text/plain");

    const request = requests[0];
    expect(request.url).not.toContain("sk-secret");
    expect(request.headers.get("authorization")).not.toContain("sk-secret");
  });

  it("percent-encodes key segments but keeps the / separators", async () => {
    const { requests, transport } = capturingTransport();
    const client = new R2Client(ENV, transport);

    await client.put("user id/mat 1.txt", new Uint8Array([1]), "text/plain");

    expect(requests[0].url).toBe(
      "https://acct123.r2.cloudflarestorage.com/materials/user%20id/mat%201.txt",
    );
  });

  it("DELETEs without a body and without a content type", async () => {
    const { requests, transport } = capturingTransport(204);
    const client = new R2Client(ENV, transport);

    await client.delete("user-1/mat-9.pdf");

    expect(requests[0].method).toBe("DELETE");
    expect(requests[0].url).toBe(
      "https://acct123.r2.cloudflarestorage.com/materials/user-1/mat-9.pdf",
    );
    expect((await requests[0].arrayBuffer()).byteLength).toBe(0);
  });

  it("maps a non-ok response to one R2Error carrying the status", async () => {
    const { transport } = capturingTransport(403, "denied");
    const client = new R2Client(ENV, transport);

    const error = await client
      .put("k", new Uint8Array([1]), "text/plain")
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(R2Error);
    expect((error as R2Error).message).toContain("403");
    expect((error as R2Error).status).toBe(403);
    expect((error as R2Error).body).toBe("denied");
  });

  it("wraps a transport crash in an R2Error as well", async () => {
    const client = new R2Client(ENV, async () => {
      throw new Error("socket gone");
    });

    await expect(client.delete("k")).rejects.toThrowError(R2Error);
  });

  it("uses one final part and checks the multipart completion response", async () => {
    const requests: Request[] = [];
    const responses = [
      new Response("<InitiateMultipartUploadResult><UploadId>upload+1/abc</UploadId></InitiateMultipartUploadResult>"),
      new Response(null, { headers: { etag: '"abcd1234"' } }),
      new Response("<CompleteMultipartUploadResult><ETag>abcd1234-1</ETag></CompleteMultipartUploadResult>"),
      new Response(null, { headers: { etag: '"abcd1234"' } }),
      new Response("<Error><Code>InternalError</Code></Error>"),
    ];
    const client = new R2Client(ENV, async (request) => {
      requests.push(request);
      return responses.shift()!;
    });
    const key = "a/small.txt";
    const id = await client.beginUpload(key, "text/plain");
    expect(id).toBe("upload+1/abc");
    await client.completeUpload(key, id, new Uint8Array([1]));
    expect(requests.map((request) => request.method)).toEqual(["POST", "PUT", "POST"]);
    expect(new URL(requests[0].url).searchParams.has("uploads")).toBe(true);
    expect(requests[0].headers.get("content-type")).toBe("text/plain");
    expect(new URL(requests[1].url).searchParams.get("uploadId")).toBe(id);
    expect(new URL(requests[1].url).searchParams.get("partNumber")).toBe("1");
    expect([...new Uint8Array(await requests[1].arrayBuffer())]).toEqual([1]);
    expect(requests[2].headers.get("if-none-match")).toBe("*");
    expect(await requests[2].text()).toContain('<ETag>"abcd1234"</ETag>');
    await expect(client.completeUpload(key, id, new Uint8Array([1]))).rejects.toThrow("did not confirm");
  });

  it("accepts a terminal NoSuchUpload fence and rejects an ambiguous abort", async () => {
    const sent: Request[] = [];
    const responses = [
      new Response(null, { status: 204 }),
      new Response("<Error><Code>NoSuchUpload</Code></Error>", { status: 404 }),
      new Response(null, { status: 204 }),
      new Response("<ListPartsResult/>"),
    ];
    const client = new R2Client(ENV, async (request) => {
      sent.push(request);
      return responses.shift()!;
    });
    await expect(client.abortUpload("a/key", "upload-id")).resolves.toBeUndefined();
    expect(sent.map((request) => request.method)).toEqual(["DELETE", "GET"]);
    expect(sent.every((request) => new URL(request.url).searchParams.get("uploadId") === "upload-id")).toBe(true);
    await expect(client.abortUpload("a/key", "upload-id")).rejects.toThrow("not confirmed closed");
  });

  it("reads exact content lengths and distinguishes a missing object from an unavailable bucket", async () => {
    const sent: Request[] = [];
    const responses = [
      new Response(null, { headers: { "content-length": "31457279" } }),
      new Response(null, { status: 404 }),
      new Response(null),
      new Response(null, { status: 404 }),
      new Response(null, { status: 404 }),
      new Response(null, { status: 503 }),
    ];
    const client = new R2Client(ENV, async (request) => {
      sent.push(request);
      return responses.shift()!;
    });
    await expect(client.objectSize("a/exists")).resolves.toBe(31_457_279);
    await expect(client.objectSize("a/missing")).resolves.toBeNull();
    expect(new URL(sent[2].url).pathname).toBe("/materials");
    expect(sent.every((request) => request.method === "HEAD")).toBe(true);
    await expect(client.objectSize("a/unreadable")).rejects.toThrow("bucket check");
    await expect(client.objectSize("a/unreadable")).rejects.toThrow("503");
  });

  it("presigns a GET URL with signQuery (phase 9c read path) without any transport call", async () => {
    const { requests, transport } = capturingTransport();
    const client = new R2Client(ENV, transport);

    const url = await client.presignedGetUrl("user-1/doc-7.pdf", {
      expiresInSeconds: 300,
      disposition: "attachment",
      filename: "library-doc-7.pdf",
    });

    // The URL is handed to the browser: the signature rides in the query
    // string, the secret stays out, and no request is ever sent.
    expect(requests).toHaveLength(0);
    const parsed = new URL(url);
    expect(`${parsed.protocol}//${parsed.host}${parsed.pathname}`).toBe(
      "https://acct123.r2.cloudflarestorage.com/materials/user-1/doc-7.pdf",
    );
    expect(parsed.searchParams.get("X-Amz-Algorithm")).toBe("AWS4-HMAC-SHA256");
    expect(parsed.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(parsed.searchParams.get("X-Amz-SignedHeaders")).toBe("host");
    expect(parsed.searchParams.get("X-Amz-Credential")).toMatch(/^ak-id\//);
    expect(parsed.searchParams.get("X-Amz-Date")).toMatch(/^\d{8}T\d{6}Z$/);
    expect(parsed.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
    expect(parsed.searchParams.get("response-content-disposition")).toBe(
      'attachment; filename="library-doc-7.pdf"',
    );
    expect(url).not.toContain("sk-secret");
  });

  it("keeps the disposition out of a generic signed GET and honors a custom expiry", async () => {
    const client = new R2Client(ENV, async () => {
      throw new Error("the presign path must never fetch");
    });

    const url = await client.presignedGetUrl("user-1/doc-7.pdf", { expiresInSeconds: 60 });
    const parsed = new URL(url);
    expect(parsed.searchParams.get("X-Amz-Expires")).toBe("60");
    expect(parsed.searchParams.has("response-content-disposition")).toBe(false);
  });

  it("retrieves a private preview with header signing and handles a missing image", async () => {
    const sent: Request[] = [];
    const client = new R2Client(ENV, async (request) => {
      sent.push(request);
      return sent.length === 1 ? new Response(new Uint8Array([137, 80, 78, 71])) : new Response(null, { status: 404 });
    });
    const image = await client.get("library-previews/pdf/v1/demo/1.png");
    expect(await image?.bytes()).toEqual(new Uint8Array([137, 80, 78, 71]));
    expect(new URL(sent[0].url).search).toBe("");
    expect(sent[0].headers.get("Authorization")).toMatch(/^AWS4-HMAC-SHA256 /);
    expect(await client.get("library-previews/pdf/v1/demo/2.png")).toBeNull();
  });
});
