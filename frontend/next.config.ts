import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // This project does not use Next.js agent rule files or upgrade prompts.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
};

export default nextConfig;
