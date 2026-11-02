import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Salon Details flag-on build used by the end-to-end tests.
    ".next-salon-v2/**",
    ".next-meetings/**",
    // Read-only reference copy of the Lovable app: not hub code, never built.
    "docs/**",
  ]),
]);

export default eslintConfig;
