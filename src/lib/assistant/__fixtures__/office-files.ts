import { crc32, deflateRawSync } from "node:zlib";
import ExcelJS from "exceljs";

/** A minimal zip writer for tests: each entry deflated, with a real central directory. */
export function zip(entries: Record<string, string | Buffer>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(entries)) {
    const raw = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
    const data = deflateRawSync(raw);
    const nameBuf = Buffer.from(name, "utf8");
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(entries).length, 8);
  eocd.writeUInt16LE(Object.keys(entries).length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const para = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

/** A real-shaped .docx: a heading, a paragraph with an escaped ampersand, a tracked deletion and a two-column table. */
export function sampleDocx(): Buffer {
  const body = [
    para("Q4 Plan"),
    `<w:p><w:r><w:t>Grow memberships &amp; retail</w:t></w:r><w:r><w:tab/><w:t>by 10%</w:t></w:r></w:p>`,
    `<w:p><w:del w:id="1"><w:r><w:delText>Removed words</w:delText></w:r></w:del><w:r><w:t>Kept words</w:t></w:r></w:p>`,
    `<w:tbl><w:tr><w:tc>${para("Store")}</w:tc><w:tc>${para("Target")}</w:tc></w:tr><w:tr><w:tc>${para("Memphis")}</w:tc><w:tc>${para("120")}</w:tc></w:tr></w:tbl>`,
  ].join("");
  return zip({
    "[Content_Types].xml": `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    "word/document.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body}</w:body></w:document>`,
  });
}

/** A real .xlsx written by ExcelJS: two sheets, a formula with its cached result and a cell that needs CSV quoting. */
export async function sampleXlsx(rows = 2): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const sales = book.addWorksheet("Sales");
  sales.addRow(["Store", "Revenue", "Note"]);
  for (let i = 0; i < rows; i += 1) sales.addRow([i === 0 ? "Memphis" : `Store ${i + 1}`, 1000 + i, i === 0 ? "up, strong" : ""]);
  sales.getCell("E1").value = { formula: "SUM(B2:B3)", result: 2001 };
  const notes = book.addWorksheet("Notes");
  notes.addRow(["Reviewed by DM"]);
  return Buffer.from(await book.xlsx.writeBuffer());
}

export const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const dataUrl = (type: string, bytes: Buffer) => `data:${type};base64,${bytes.toString("base64")}`;
