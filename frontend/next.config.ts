import path from "node:path";
import type { NextConfig } from "next";
import { DEFAULT_API } from "./src/lib/config";
import { securityHeaders } from "./src/lib/security-headers";

// The repo root, so the app can read the saved API samples in documentation/api.
const repoRoot = path.join(__dirname, "..");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // A small server folder with only the packages it needs. Only frontend/Dockerfile asks for it,
  // since `npm start` runs the normal build.
  output: process.env.KLYBITE_STANDALONE === "true" ? "standalone" : undefined,
  async headers() {
    const headers = securityHeaders({
      apiUrl: process.env.NEXT_PUBLIC_KLYBITE_API_URL ?? DEFAULT_API,
      dev: process.env.NODE_ENV === "development",
    });
    return [{ source: "/(.*)", headers }];
  },
  // Search used to be its own page. Old links and saved ones keep working, with their search kept.
  async redirects() {
    return [
      { source: "/search", missing: [{ type: "query", key: "q" }], destination: "/map?view=list", permanent: false },
      { source: "/search", destination: "/map", permanent: false },
    ];
  },
  // Stops `next dev` from writing an AGENTS.md. Our agent rules live in CLAUDE.md.
  agentRules: false,
  turbopack: { root: repoRoot },
  outputFileTracingRoot: repoRoot,
  outputFileTracingIncludes: {
    "/mock/v1/[...path]": ["../documentation/api/samples/**/*.json"],
  },
};

export default nextConfig;
