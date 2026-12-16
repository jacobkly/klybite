import path from "node:path";
import type { NextConfig } from "next";

// The repo root, so the app can read the saved API samples in documentation/api.
const repoRoot = path.join(__dirname, "..");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Stops `next dev` from writing an AGENTS.md. Our agent rules live in CLAUDE.md.
  agentRules: false,
  turbopack: { root: repoRoot },
  outputFileTracingRoot: repoRoot,
  outputFileTracingIncludes: {
    "/mock/v1/[...path]": ["../documentation/api/samples/**/*.json"],
  },
};

export default nextConfig;
