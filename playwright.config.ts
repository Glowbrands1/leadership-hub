import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.PORT ?? 3200);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;

// Salon Details (SALON_V2=on) suites run against a second build in .next-salon-v2:
//   npm run build:salon-v2 && npm run test:e2e:salon
const SALON_V2 = !!process.env.E2E_SALON_V2;
const SALON_PORT = Number(process.env.SALON_PORT ?? 3201);
const salonURL = process.env.E2E_SALON_BASE_URL ?? `http://localhost:${SALON_PORT}`;
const SALON_SPECS = /salon-details.*\.spec\.ts/;

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./test-results",
  fullyParallel: true,
  reporter: [["list"]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    // Cloud sessions ship a system Chromium; use it when present instead of downloading.
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : {},
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1360, height: 1000 } }, testIgnore: SALON_SPECS },
    { name: "mobile", use: { ...devices["Pixel 7"] }, grep: /@mobile/, testIgnore: SALON_SPECS },
    ...(SALON_V2
      ? [
          { name: "salon-desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1360, height: 1000 }, baseURL: salonURL }, testMatch: SALON_SPECS },
          { name: "salon-mobile", use: { ...devices["Pixel 7"], baseURL: salonURL }, testMatch: SALON_SPECS, grep: /@mobile/ },
        ]
      : []),
  ],
  webServer: [
    ...(process.env.E2E_BASE_URL || SALON_V2
      ? []
      : [
          {
            command: `npm run start -- --port ${PORT}`,
            url: baseURL,
            reuseExistingServer: !process.env.CI,
            timeout: 60_000,
          },
        ]),
    ...(SALON_V2 && !process.env.E2E_SALON_BASE_URL
      ? [
          {
            command: `NEXT_DIST_DIR=.next-salon-v2 SALON_V2=on npm run start -- --port ${SALON_PORT}`,
            url: `${salonURL}/salon`,
            reuseExistingServer: !process.env.CI,
            timeout: 60_000,
          },
        ]
      : []),
  ],
});
