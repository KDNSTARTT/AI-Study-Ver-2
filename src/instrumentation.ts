// Local Next.js development hosts the PDF preview-render schedule.
export async function register() {
  if (process.env.NODE_ENV !== "development" || process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startLibraryPreviewScheduler } = await import(
    "./lib/cloudflare/library-preview-scheduler"
  );
  startLibraryPreviewScheduler();
}
