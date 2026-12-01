import { beforeEach, expect, it, vi } from "vitest";
import { NotSignedInError } from "@/lib/data-provider";
import { GET } from "./route";

const getLibraryPdfPage = vi.hoisted(() => vi.fn());
vi.mock("@/lib/data-provider", async (original) => ({
  ...await original<typeof import("@/lib/data-provider")>(),
  getDataProvider: () => ({ getLibraryPdfPage }),
}));

beforeEach(() => getLibraryPdfPage.mockReset());

function request(page: string) {
  return GET(new Request("https://example.test"), { params: Promise.resolve({ id: "doc", page }) });
}

it("returns only PNG bytes with no-store headers", async () => {
  const bytes = new Uint8Array([137, 80, 78, 71]);
  getLibraryPdfPage.mockResolvedValue(new Response(bytes).body);
  const response = await request("17");
  expect(getLibraryPdfPage).toHaveBeenCalledWith("doc", 17);
  expect(response.status).toBe(200);
  expect(response.headers.get("Content-Type")).toBe("image/png");
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(response.headers.get("Location")).toBeNull();
  expect(await response.bytes()).toEqual(bytes);
});

it("denies unauthenticated, unavailable and malformed page requests", async () => {
  getLibraryPdfPage.mockRejectedValueOnce(new NotSignedInError()).mockResolvedValueOnce(null);
  expect((await request("1")).status).toBe(401);
  expect((await request("2")).status).toBe(404);
  expect((await request("1.pdf")).status).toBe(404);
  expect(getLibraryPdfPage).toHaveBeenCalledTimes(2);
});
