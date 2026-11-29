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
  // The import review takes the parsed dataset (a few MB of JSON) through a Server Action; the action refuses more than 4 MB,
  // which is also under the 4.5 MB request limit of Vercel's serverless functions.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  // Real salon data and its source files must never be traced into a deployment.
  outputFileTracingExcludes: {
    "/**": ["data/private/**", "tools/**"],
  },
  // BCS lease PDFs: read from disk by the signed-in-only route that previews them; never in a public folder.
  outputFileTracingIncludes: {
    "/leases/docs/[store]/[file]": ["./src/lib/data/lease-docs/**/*.pdf"],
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
