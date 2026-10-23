import { existsSync, readFileSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.PORT ?? 3200);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;

// Salon Details (SALON_V2=on) suites run against a second build in .next-salon-v2:
//   npm run build:salon-v2 && npm run test:e2e:salon
const SALON_V2 = !!process.env.E2E_SALON_V2;
const SALON_PORT = Number(process.env.SALON_PORT ?? 3201);
const salonURL = process.env.E2E_SALON_BASE_URL ?? `http://localhost:${SALON_PORT}`;
const SALON_SPECS = /salon-details.*\.spec\.ts/;

// The same build serving the fictional sample set (SALON_DATA_SOURCE=sample), as published:
//   npm run build:salon-v2 && npm run test:e2e:sample
const SAMPLE = !!process.env.E2E_SALON_SAMPLE;
const SAMPLE_PORT = Number(process.env.SAMPLE_PORT ?? 3202);
const sampleURL = process.env.E2E_SAMPLE_BASE_URL ?? `http://localhost:${SAMPLE_PORT}`;
const SAMPLE_SPECS = /salon-sample\.spec\.ts/;

// Marissa's data from the encrypted copy, behind a test password (as it will be published):
//   npm run build:salon-v2 && npm run test:e2e:locked
// Uses the local key in data/private/salon-data.key; the real password is never used here.
const LOCKED = !!process.env.E2E_SALON_LOCKED;
const LOCKED_PORT = Number(process.env.LOCKED_PORT ?? 3203);
const lockedURL = `http://localhost:${LOCKED_PORT}`;
const LOCKED_SPECS = /salon-locked\.spec\.ts/;
const KEY_FILE = "data/private/salon-data.key";
const localKey = LOCKED && existsSync(KEY_FILE) ? readFileSync(KEY_FILE, "utf8").trim() : "";
const testPassword = process.env.E2E_SALON_PASSWORD ?? "e2e-only-password";
const ALL_SALON_SPECS = [SALON_SPECS, SAMPLE_SPECS, LOCKED_SPECS];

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
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1360, height: 1000 } }, testIgnore: ALL_SALON_SPECS },
    { name: "mobile", use: { ...devices["Pixel 7"] }, grep: /@mobile/, testIgnore: ALL_SALON_SPECS },
    ...(SALON_V2
      ? [
          { name: "salon-desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1360, height: 1000 }, baseURL: salonURL }, testMatch: SALON_SPECS },
          { name: "salon-mobile", use: { ...devices["Pixel 7"], baseURL: salonURL }, testMatch: SALON_SPECS, grep: /@mobile/ },
        ]
      : []),
    ...(SAMPLE
      ? [
          { name: "sample-desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1360, height: 1000 }, baseURL: sampleURL }, testMatch: SAMPLE_SPECS },
          { name: "sample-mobile", use: { ...devices["Pixel 7"], baseURL: sampleURL }, testMatch: SAMPLE_SPECS, grep: /@mobile/ },
        ]
      : []),
    ...(LOCKED
      ? [
          { name: "locked-desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1360, height: 1000 }, baseURL: lockedURL }, testMatch: LOCKED_SPECS },
          { name: "locked-mobile", use: { ...devices["Pixel 7"], baseURL: lockedURL }, testMatch: LOCKED_SPECS, grep: /@mobile/ },
        ]
      : []),
  ],
  webServer: [
    ...(process.env.E2E_BASE_URL || SALON_V2 || SAMPLE || LOCKED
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
    ...(LOCKED
      ? [
          {
            command: `SALON_DATA_SOURCE=encrypted NEXT_DIST_DIR=.next-salon-v2 SALON_V2=on npm run start -- --port ${LOCKED_PORT}`,
            url: `${lockedURL}/salon`,
            env: { SALON_DATA_KEY: localKey, SALON_PASSWORD: testPassword },
            reuseExistingServer: false,
            timeout: 60_000,
          },
        ]
      : []),
    ...(SAMPLE && !process.env.E2E_SAMPLE_BASE_URL
      ? [
          {
            command: `SALON_DATA_SOURCE=sample NEXT_DIST_DIR=.next-salon-v2 SALON_V2=on npm run start -- --port ${SAMPLE_PORT}`,
            url: `${sampleURL}/salon`,
            reuseExistingServer: !process.env.CI,
            timeout: 60_000,
          },
        ]
      : []),
  ],
});
