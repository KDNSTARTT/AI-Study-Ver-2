// Local Next.js development hosts the PDF preview-render schedule.
export async function register() {
  // Keep the import inside the runtime branch so Webpack can drop it from
  // Edge bundles, where Node's child_process API is unavailable.
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NODE_ENV === "development") {
    const { startLibraryPreviewScheduler } = await import(
      "./lib/cloudflare/library-preview-scheduler"
    );
    startLibraryPreviewScheduler();
  }
}
