// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { bcsTestWorkbook } from "./test-workbook";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
const { importBcsFile, MAX_BCS_FILE_BYTES } = await import("./data.server");

afterEach(() => vi.unstubAllEnvs());

describe("importBcsFile: checks before anything reaches the database", () => {
  it("refuses what is not a BCS .xlsx report, in plain words", async () => {
    expect(await importBcsFile("report.csv", new Uint8Array([1]))).toMatchObject({ ok: false, message: expect.stringContaining(".xlsx") });
    expect(await importBcsFile("empty.xlsx", new Uint8Array())).toMatchObject({ ok: false, message: "The file is empty." });
    expect(await importBcsFile("big.xlsx", new Uint8Array(MAX_BCS_FILE_BYTES + 1))).toMatchObject({ ok: false, message: expect.stringContaining("3 MB") });
    expect(await importBcsFile("fake.xlsx", new TextEncoder().encode("not a zip"))).toMatchObject({ ok: false, message: "The file could not be read as an Excel workbook." });
    const noFigures = await bcsTestWorkbook({ summaries: false });
    expect(await importBcsFile("other.xlsx", noFigures)).toMatchObject({ ok: false, message: expect.stringContaining("No BCS Daily Summary") });
  });

  it("reads a Daily Summary layout workbook (fixture mode: nothing is saved)", async () => {
    vi.stubEnv("REPORTING_DATA_SOURCE", "fixture");
    vi.stubEnv("VERCEL_ENV", "preview");
    const res = await importBcsFile("BCS_Daily_Summary.xlsx", await bcsTestWorkbook({ extraStore: true }));
    expect(res).toEqual({ ok: true, file: "BCS_Daily_Summary.xlsx", status: "imported", asOf: "2026-12-12", sheets: ["Daily", "PTD", "YTD"], stores: 7, skipped: ["NE Elsewhere"] });
  });
});
