import { inflateRawSync } from "node:zlib";
import { DEFAULT_ARCHIVE_LIMITS, type ArchiveLimits } from "./limits";

/**
 * Looks inside an .xlsx (a zip) BEFORE the spreadsheet library sees it. Returns a fixed reason code, never a name or byte.
 *
 *  - entry count, per-entry and total uncompressed size, and compression ratio are read from the central directory and refused
 *    when over the limits (zip bomb);
 *  - each entry is then inflated here with a hard output cap equal to its DECLARED size, so an archive that lies about its size
 *    is caught before ExcelJS inflates anything (declared and actual sizes must agree);
 *  - encrypted entries, zip64, unusual compression methods, odd entry names, macro content (xl/vbaProject.bin, macro sheets,
 *    ActiveX, embedded objects, a macro-enabled content type) are refused;
 *  - a real workbook must hold [Content_Types].xml and xl/workbook.xml.
 */
export type ArchiveVerdict = { ok: true } | { ok: false; reason: ArchiveRefusal };
export type ArchiveRefusal =
  | "not_a_zip" | "zip64_unsupported" | "too_many_entries" | "entry_too_large" | "archive_too_large" | "ratio_too_high"
  | "encrypted_entry" | "unsupported_compression" | "bad_entry_name" | "macro_content" | "size_mismatch" | "corrupt_archive"
  | "not_a_workbook" | "too_many_worksheets";

const EOCD_SIG = 0x06054b50, CD_SIG = 0x02014b50, LOCAL_SIG = 0x04034b50;
const MACRO_NAME = /(^|\/)(vbaProject\.bin|vbaProjectSignature\.bin)$|^xl\/(macrosheets|dialogsheets|activeX|embeddings)\//i;

export function inspectXlsxArchive(bytes: Uint8Array, limits: ArchiveLimits = DEFAULT_ARCHIVE_LIMITS): ArchiveVerdict {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (buf.length < 22 || buf.readUInt32LE(0) !== LOCAL_SIG) return { ok: false, reason: "not_a_zip" };

  // End of central directory: scan back over at most the maximum comment length.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i -= 1) {
    if (buf.readUInt32LE(i) === EOCD_SIG) { eocd = i; break; }
  }
  if (eocd < 0) return { ok: false, reason: "not_a_zip" };
  const entries = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (entries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) return { ok: false, reason: "zip64_unsupported" };
  if (entries > limits.maxEntries) return { ok: false, reason: "too_many_entries" };
  if (cdOffset + cdSize > eocd) return { ok: false, reason: "corrupt_archive" };

  interface Entry { name: string; method: number; csize: number; usize: number; local: number }
  const list: Entry[] = [];
  let pos = cdOffset;
  let total = 0;
  for (let n = 0; n < entries; n += 1) {
    if (pos + 46 > cdOffset + cdSize || buf.readUInt32LE(pos) !== CD_SIG) return { ok: false, reason: "corrupt_archive" };
    const flags = buf.readUInt16LE(pos + 8);
    const method = buf.readUInt16LE(pos + 10);
    const csize = buf.readUInt32LE(pos + 20);
    const usize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const local = buf.readUInt32LE(pos + 42);
    if (pos + 46 + nameLen + extraLen + commentLen > cdOffset + cdSize) return { ok: false, reason: "corrupt_archive" };
    const name = buf.toString("utf8", pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen + extraLen + commentLen;

    if (flags & 1) return { ok: false, reason: "encrypted_entry" };
    if (method !== 0 && method !== 8) return { ok: false, reason: "unsupported_compression" };
    if (csize === 0xffffffff || usize === 0xffffffff) return { ok: false, reason: "zip64_unsupported" };
    if (name.includes("\0") || name.includes("\\") || name.startsWith("/") || name.split("/").includes("..") || nameLen > 255) {
      return { ok: false, reason: "bad_entry_name" };
    }
    if (MACRO_NAME.test(name)) return { ok: false, reason: "macro_content" };
    if (usize > limits.maxEntryUncompressedBytes) return { ok: false, reason: "entry_too_large" };
    total += usize;
    if (total > limits.maxTotalUncompressedBytes) return { ok: false, reason: "archive_too_large" };
    if (usize > limits.ratioFloorBytes && usize / Math.max(csize, 1) > limits.maxRatio) return { ok: false, reason: "ratio_too_high" };
    list.push({ name, method, csize, usize, local });
  }

  const names = new Set(list.map((e) => e.name));
  if (!names.has("[Content_Types].xml") || !names.has("xl/workbook.xml")) return { ok: false, reason: "not_a_workbook" };
  if (list.filter((e) => /^xl\/worksheets\/[^/]+\.xml$/i.test(e.name)).length > limits.maxWorksheets) return { ok: false, reason: "too_many_worksheets" };

  // Verify the declared sizes by inflating each entry with a hard cap; keep [Content_Types].xml to check for macros.
  let contentTypes = "";
  for (const entry of list) {
    if (entry.local + 30 > buf.length || buf.readUInt32LE(entry.local) !== LOCAL_SIG) return { ok: false, reason: "corrupt_archive" };
    const start = entry.local + 30 + buf.readUInt16LE(entry.local + 26) + buf.readUInt16LE(entry.local + 28);
    if (start + entry.csize > buf.length) return { ok: false, reason: "corrupt_archive" };
    const data = buf.subarray(start, start + entry.csize);
    let out: Buffer;
    if (entry.method === 0) {
      if (entry.csize !== entry.usize) return { ok: false, reason: "size_mismatch" };
      out = data;
    } else {
      try {
        out = inflateRawSync(data, { maxOutputLength: entry.usize + 1 });
      } catch (error) {
        return { ok: false, reason: (error as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" ? "size_mismatch" : "corrupt_archive" };
      }
      if (out.length !== entry.usize) return { ok: false, reason: "size_mismatch" };
    }
    if (entry.name === "[Content_Types].xml") contentTypes = out.length <= 1024 * 1024 ? out.toString("utf8") : "";
  }
  if (!contentTypes || /macroEnabled|vbaProject|ms-excel\.sheet\.binary|ms-office\.vbaProject/i.test(contentTypes)) {
    return { ok: false, reason: contentTypes ? "macro_content" : "not_a_workbook" };
  }
  return { ok: true };
}
