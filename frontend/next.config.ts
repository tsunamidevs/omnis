import type { NextConfig } from "next";

const staticExport = process.env.STATIC_EXPORT === "1";

const nextConfig: NextConfig = {
  // This project does not use Next.js agent rule files or upgrade prompts.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
  // `npm run build:static` writes a backend-free copy of the dashboard to out/.
  ...(staticExport
    ? {
        output: "export" as const,
        basePath: process.env.NEXT_PUBLIC_BASE_PATH || undefined,
        trailingSlash: true,
        images: { unoptimized: true },
      }
    : {}),
};

export default nextConfig;
