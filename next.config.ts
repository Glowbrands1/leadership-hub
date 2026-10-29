import type { NextConfig } from "next";
import { isSalonV2Enabled } from "./src/lib/salon/feature-flag";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // SALON_V2 on: /salon serves the migrated Salon Details interface (same URL and links).
  // Off (default): no rewrite, and /salon is the original page.
  async rewrites() {
    return isSalonV2Enabled() ? { beforeFiles: [{ source: "/salon", destination: "/salon/details" }] } : [];
  },
  // Lets the Salon Details flag-on build (SALON_V2=on) live beside the default
  // build during end-to-end tests. Unset everywhere else, including Vercel.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Documents are uploaded through a Server Action (the Hub allows files up to 25 MB; the action refuses anything larger).
  experimental: { serverActions: { bodySizeLimit: "27mb" } },
  // Real salon data and its source files must never be traced into a deployment.
  outputFileTracingExcludes: {
    "/**": ["data/private/**", "tools/**"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
