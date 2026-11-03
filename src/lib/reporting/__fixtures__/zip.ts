import { crc32, deflateRawSync } from "node:zlib";

/** Builds a zip by hand so tests can make hostile archives: bombs, lying sizes, macro parts. Synthetic content only. */
export interface ZipEntry { name: string; data: Buffer; /** Declare this uncompressed size instead of the real one. */ declaredSize?: number; store?: boolean; encrypted?: boolean }

export function makeZip(entries: ZipEntry[]): Uint8Array {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const method = e.store ? 0 : 8;
    const body = e.store ? e.data : deflateRawSync(e.data, { level: 9 });
    const name = Buffer.from(e.name, "utf8");
    const crc = crc32(e.data) >>> 0;
    const usize = e.declaredSize ?? e.data.length;
    const flags = e.encrypted ? 1 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(flags, 6); local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(usize, 22); local.writeUInt16LE(name.length, 26);
    parts.push(local, name, body);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(flags, 8); cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(body.length, 20); cd.writeUInt32LE(usize, 24); cd.writeUInt16LE(name.length, 28);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, name);
    offset += 30 + name.length + body.length;
  }
  const cdBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12); eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, cdBuf, eocd]));
}

export const MINIMAL_CONTENT_TYPES = Buffer.from('<?xml version="1.0"?><Types><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>');
export const MACRO_CONTENT_TYPES = Buffer.from('<?xml version="1.0"?><Types><Override PartName="/xl/workbook.xml" ContentType="application/vnd.ms-excel.sheet.macroEnabled.main+xml"/></Types>');

/** A structurally valid empty-ish workbook archive (enough for the guard, not for ExcelJS). */
export const minimalWorkbookEntries = (): ZipEntry[] => [
  { name: "[Content_Types].xml", data: MINIMAL_CONTENT_TYPES },
  { name: "xl/workbook.xml", data: Buffer.from("<workbook/>") },
];
