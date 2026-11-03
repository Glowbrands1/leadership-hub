import { describe, expect, it } from "vitest";
import { inspectXlsxArchive } from "./zip-guard";
import { DEFAULT_ARCHIVE_LIMITS } from "./limits";
import { MACRO_CONTENT_TYPES, makeZip, minimalWorkbookEntries } from "../__fixtures__/zip";
import { buildCompWorkbook } from "../__fixtures__/comp-workbook";

const small = { ...DEFAULT_ARCHIVE_LIMITS, maxEntries: 20, maxEntryUncompressedBytes: 2 * 1024 * 1024, maxTotalUncompressedBytes: 3 * 1024 * 1024 };

describe("zip guard", () => {
  it("accepts a real workbook written by ExcelJS", async () => {
    expect(inspectXlsxArchive(await buildCompWorkbook())).toEqual({ ok: true });
  });

  it("refuses non-zip bytes, HTML and an empty array", () => {
    expect(inspectXlsxArchive(new TextEncoder().encode("<html>x</html>"))).toEqual({ ok: false, reason: "not_a_zip" });
    expect(inspectXlsxArchive(new Uint8Array(0))).toEqual({ ok: false, reason: "not_a_zip" });
    expect(inspectXlsxArchive(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]))).toEqual({ ok: false, reason: "not_a_zip" });
  });

  it("refuses a synthetic zip bomb: one highly compressible entry far larger than the limits (ratio and size)", () => {
    const bomb = makeZip([...minimalWorkbookEntries(), { name: "xl/worksheets/sheet1.xml", data: Buffer.alloc(8 * 1024 * 1024, 0x61) }]);
    expect(bomb.length).toBeLessThan(100 * 1024); // a few KB on the wire
    expect(inspectXlsxArchive(bomb, small)).toEqual({ ok: false, reason: "entry_too_large" });
    const ratioOnly = makeZip([...minimalWorkbookEntries(), { name: "xl/worksheets/sheet1.xml", data: Buffer.alloc(1_500_000, 0x61) }]);
    expect(inspectXlsxArchive(ratioOnly, { ...small, maxEntryUncompressedBytes: 4 * 1024 * 1024 })).toEqual({ ok: false, reason: "ratio_too_high" });
  });

  it("refuses many medium entries whose total is over the limit, and too many entries", () => {
    const many = makeZip([...minimalWorkbookEntries(), ...Array.from({ length: 4 }, (_, i) => ({ name: `xl/media/${i}.bin2`, data: Buffer.from(Array.from({ length: 1_000_000 }, (_, k) => (k * 2654435761 + i) & 255)) }))]);
    expect(inspectXlsxArchive(many, { ...small, maxTotalUncompressedBytes: 2 * 1024 * 1024 })).toEqual({ ok: false, reason: "archive_too_large" });
    const files = makeZip([...minimalWorkbookEntries(), ...Array.from({ length: 30 }, (_, i) => ({ name: `docProps/${i}.xml`, data: Buffer.from("<a/>") }))]);
    expect(inspectXlsxArchive(files, small)).toEqual({ ok: false, reason: "too_many_entries" });
  });

  it("refuses an archive that LIES about an entry's size (declares small, inflates large)", () => {
    const liar = makeZip([...minimalWorkbookEntries(), { name: "xl/worksheets/sheet1.xml", data: Buffer.alloc(900_000, 0x62), declaredSize: 1000 }]);
    expect(inspectXlsxArchive(liar, small)).toEqual({ ok: false, reason: "size_mismatch" });
  });

  it("refuses a synthetic .xlsm (macro content type and vbaProject.bin)", () => {
    const byContentType = makeZip([{ name: "[Content_Types].xml", data: MACRO_CONTENT_TYPES }, { name: "xl/workbook.xml", data: Buffer.from("<workbook/>") }]);
    expect(inspectXlsxArchive(byContentType)).toEqual({ ok: false, reason: "macro_content" });
    const byPart = makeZip([...minimalWorkbookEntries(), { name: "xl/vbaProject.bin", data: Buffer.from("MACRO") }]);
    expect(inspectXlsxArchive(byPart)).toEqual({ ok: false, reason: "macro_content" });
    for (const name of ["xl/macrosheets/sheet1.xml", "xl/activeX/activeX1.xml", "xl/embeddings/oleObject1.bin"]) {
      expect(inspectXlsxArchive(makeZip([...minimalWorkbookEntries(), { name, data: Buffer.from("x") }]))).toEqual({ ok: false, reason: "macro_content" });
    }
  });

  it("refuses encrypted entries, path-traversal names, and archives that are not workbooks", () => {
    expect(inspectXlsxArchive(makeZip([...minimalWorkbookEntries(), { name: "xl/s.xml", data: Buffer.from("x"), encrypted: true }]))).toEqual({ ok: false, reason: "encrypted_entry" });
    expect(inspectXlsxArchive(makeZip([...minimalWorkbookEntries(), { name: "../evil.xml", data: Buffer.from("x") }]))).toEqual({ ok: false, reason: "bad_entry_name" });
    expect(inspectXlsxArchive(makeZip([{ name: "readme.txt", data: Buffer.from("hello") }]))).toEqual({ ok: false, reason: "not_a_workbook" });
  });

  it("refuses a truncated archive", async () => {
    const real = await buildCompWorkbook();
    expect(inspectXlsxArchive(real.subarray(0, real.length - 40)).ok).toBe(false);
  });
});
