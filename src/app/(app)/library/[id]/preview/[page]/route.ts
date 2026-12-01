import { getDataProvider, NotSignedInError } from "@/lib/data-provider";

export const runtime = "nodejs";

const headers = {
  "Cache-Control": "private, no-store",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; page: string }> },
) {
  const { id, page } = await params;
  if (!/^[1-9]\d*$/.test(page)) return new Response(null, { status: 404, headers });
  try {
    const image = await getDataProvider().getLibraryPdfPage(id, Number(page));
    if (!image) return new Response(null, { status: 404, headers });
    return new Response(image, { headers: { ...headers, "Content-Type": "image/png" } });
  } catch (error) {
    if (error instanceof NotSignedInError) return new Response(null, { status: 401, headers });
    throw error;
  }
}
