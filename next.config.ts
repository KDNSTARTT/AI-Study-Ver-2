import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin();

const nextConfig: NextConfig = {
  experimental: {
    // Two Next-16 layers cap server-action uploads; raise both so files up
    // to MAX_MATERIAL_BYTES (20 MB) reach the action's own size check.
    proxyClientMaxBodySize: "25mb",
    serverActions: { bodySizeLimit: "25mb" },
  },
};

export default withNextIntl(nextConfig);
