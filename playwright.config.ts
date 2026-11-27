import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";
import { encryptDataset } from "./src/lib/salon/dataset-crypto";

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

// Marissa's data from an encrypted copy, behind a test password (as it will be published):
//   npm run build:salon-v2 && npm run test:e2e:locked
// Each run encrypts the private dataset with a throwaway key pair into data/private/e2e
// (git-ignored); the real private key and password are never used here.
const LOCKED = !!process.env.E2E_SALON_LOCKED;
const LOCKED_PORT = Number(process.env.LOCKED_PORT ?? 3203);
const lockedURL = `http://localhost:${LOCKED_PORT}`;
const LOCKED_SPECS = /salon-locked\.spec\.ts/;
const testPassword = process.env.E2E_SALON_PASSWORD ?? "e2e-only-test-passphrase";
function throwawayEncryptedCopy() {
  const source = "data/private/salon-details.json";
  if (!existsSync(source)) return { SALON_DATA_PRIVATE_KEY: "" };
  const pair = generateKeyPairSync("rsa", { modulusLength: 3072 });
  mkdirSync("data/private/e2e", { recursive: true });
  const file = "data/private/e2e/salon-dataset.enc.json";
  writeFileSync(file, JSON.stringify(encryptDataset(readFileSync(source, "utf8"), pair.publicKey.export({ type: "spki", format: "der" }).toString("base64"))));
  return {
    SALON_DATA_ENCRYPTED_FILE: `${process.cwd()}/${file}`,
    SALON_DATA_PRIVATE_KEY: pair.privateKey.export({ type: "pkcs8", format: "der" }).toString("base64"),
  };
}
// Workers re-read this file; only the main process (which starts the server) makes the copy.
const lockedEnv = LOCKED && !process.env.TEST_WORKER_INDEX ? throwawayEncryptedCopy() : {};
// Reporting tab against synthetic fixture data (REPORTING_SHOW=on REPORTING_DATA_SOURCE=fixture), at 1280 and 390 px:
//   npm run build && npm run test:e2e:reporting
const REPORTING = !!process.env.E2E_REPORTING;
const REPORTING_PORT = Number(process.env.REPORTING_PORT ?? 3205);
const reportingURL = `http://localhost:${REPORTING_PORT}`;
const REPORTING_SPECS = /reporting\.spec\.ts/;
// L10 meetings in synthetic fixture mode (MEETINGS_DATA_SOURCE=fixture: in-memory, no database, never production).
// Its own build in .next-meetings, made WITH the fixture setting: settings must be the same at build and start
// (as on Vercel), or the prerendered shell and the request differ and React reports a false hydration mismatch.
//   npm run build:meetings-fixture && npm run test:e2e:meetings
const MEETINGS = !!process.env.E2E_MEETINGS_FIXTURE;
const MEETINGS_PORT = Number(process.env.MEETINGS_PORT ?? 3204);
// E2E_MEETINGS_BASE_URL points the project at a server you started yourself (for example `next dev` with
// MEETINGS_DATA_SOURCE=fixture, for the voice screenshots), and then no server is started here.
const meetingsURL = process.env.E2E_MEETINGS_BASE_URL ?? `http://localhost:${MEETINGS_PORT}`;
const MEETINGS_SPECS = /(?<!voice)\.meetings-fixture\.spec\.ts/;
const VOICE_SPECS = /voice\.meetings-fixture\.spec\.ts/;
const ALL_SALON_SPECS = [SALON_SPECS, SAMPLE_SPECS, LOCKED_SPECS, MEETINGS_SPECS, VOICE_SPECS, REPORTING_SPECS];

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
    ...(REPORTING
      ? [
          { name: "reporting-desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 }, baseURL: reportingURL }, testMatch: REPORTING_SPECS },
          { name: "reporting-mobile", use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 }, baseURL: reportingURL }, testMatch: REPORTING_SPECS, grep: /@mobile/ },
        ]
      : []),
    ...(LOCKED
      ? [
          { name: "locked-desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1360, height: 1000 }, baseURL: lockedURL }, testMatch: LOCKED_SPECS },
          { name: "locked-mobile", use: { ...devices["Pixel 7"], baseURL: lockedURL }, testMatch: LOCKED_SPECS, grep: /@mobile/ },
        ]
      : []),
    ...(MEETINGS
      ? [
          { name: "meetings-desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1360, height: 1000 }, baseURL: meetingsURL }, testMatch: MEETINGS_SPECS },
          // The voice mic needs a microphone: Chromium's fake device, with the permission prompt answered "allow".
          {
            name: "meetings-voice",
            use: {
              ...devices["Desktop Chrome"],
              viewport: { width: 1360, height: 1000 },
              baseURL: meetingsURL,
              permissions: ["microphone"],
              launchOptions: {
                ...(process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : {}),
                args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
              },
            },
            testMatch: VOICE_SPECS,
          },
        ]
      : []),
  ],
  webServer: [
    ...(REPORTING && !process.env.E2E_REPORTING_BASE_URL
      ? [
          {
            command: `REPORTING_SHOW=on REPORTING_DATA_SOURCE=fixture NEXT_DIST_DIR=.next npm run start -- --port ${REPORTING_PORT}`,
            url: `${reportingURL}/reporting`,
            reuseExistingServer: !process.env.CI,
            timeout: 60_000,
          },
        ]
      : []),
    ...(process.env.E2E_BASE_URL || SALON_V2 || SAMPLE || LOCKED || MEETINGS || REPORTING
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
            env: { ...lockedEnv, SALON_PASSWORD: testPassword },
            reuseExistingServer: false,
            timeout: 60_000,
          },
        ]
      : []),
    ...(MEETINGS && !process.env.E2E_MEETINGS_BASE_URL
      ? [
          {
            command: `NEXT_DIST_DIR=.next-meetings MEETINGS_DATA_SOURCE=fixture npm run start -- --port ${MEETINGS_PORT}`,
            url: `${meetingsURL}/meetings`,
            // A fresh server each run: the fixture store lives in memory and the test changes it.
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
