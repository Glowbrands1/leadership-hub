import "server-only";

import { inflateRawSync } from "node:zlib";
import type { UIMessage } from "ai";
import { inspectXlsxArchive } from "@/lib/reporting/inbound/zip-guard";
import { readWorkbook } from "@/lib/reporting/vendor/sunny@9879bcd/workbook";
import { READ_AS_TEXT, resolveAttachment, type AttachmentKind } from "./attachment-types";

/**
 * Word (.docx), Excel (.xlsx), CSV and text/Markdown attachments are read into text here, on the server, and reach the
 * model as text parts: Claude reads images and PDFs natively but not Office files. Nothing is stored; the bytes live only
 * for this request. Ported from Ask Sunny's chat attachments (Sunny PR #1355) to the Hub's route (27 Nov 2026).
 *
 * Spend guard: each file's text is capped at MAX_FILE_TEXT_CHARS and a request's attachment text at MAX_REQUEST_TEXT_CHARS
 * (the whole conversation is resent every turn), so a big spreadsheet can't run up a large bill; the model is told when
 * text was cut.
 */
export const MAX_FILE_TEXT_CHARS = 120_000;
export const MAX_REQUEST_TEXT_CHARS = 300_000;

/** A file that couldn't be read: the message is safe to show the person (it names the file, never its contents). */
export class AttachmentReadError extends Error {}

const LABEL: Record<AttachmentKind, string> = { image: "image", pdf: "PDF", docx: "Word document", xlsx: "Excel workbook", csv: "CSV file", text: "text file" };

/* ── Zip (for .docx) ─────────────────────────────────────── */

const EOCD_SIG = 0x06054b50, CD_SIG = 0x02014b50, LOCAL_SIG = 0x04034b50;
/** word/document.xml of a 10 MB file is well under this; anything bigger is a zip bomb. */
const MAX_ENTRY_BYTES = 40 * 1024 * 1024;
const MAX_RATIO = 200;

/** Reads one entry of a zip with hard caps (declared size, ratio, inflate output). Returns null when the entry is absent. */
export function readZipEntry(bytes: Uint8Array, wanted: string): Buffer | null {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (buf.length < 22 || buf.readUInt32LE(0) !== LOCAL_SIG) throw new Error("not_a_zip");
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i -= 1) {
    if (buf.readUInt32LE(i) === EOCD_SIG) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("not_a_zip");
  const entries = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (cdOffset + cdSize > eocd) throw new Error("corrupt_archive");
  let pos = cdOffset;
  for (let n = 0; n < entries; n += 1) {
    if (pos + 46 > cdOffset + cdSize || buf.readUInt32LE(pos) !== CD_SIG) throw new Error("corrupt_archive");
    const flags = buf.readUInt16LE(pos + 8);
    const method = buf.readUInt16LE(pos + 10);
    const csize = buf.readUInt32LE(pos + 20);
    const usize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const local = buf.readUInt32LE(pos + 42);
    const name = buf.toString("utf8", pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen + extraLen + commentLen;
    if (name !== wanted) continue;
    if (flags & 1) throw new Error("encrypted_entry");
    if (method !== 0 && method !== 8) throw new Error("unsupported_compression");
    if (usize > MAX_ENTRY_BYTES || (usize > 1024 * 1024 && usize / Math.max(csize, 1) > MAX_RATIO)) throw new Error("entry_too_large");
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== LOCAL_SIG) throw new Error("corrupt_archive");
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    if (start + csize > buf.length) throw new Error("corrupt_archive");
    const data = buf.subarray(start, start + csize);
    if (method === 0) return Buffer.from(data);
    // The output cap is the declared size: an entry that lies about its size fails instead of inflating without limit.
    const out = inflateRawSync(data, { maxOutputLength: usize + 1 });
    if (out.length !== usize) throw new Error("size_mismatch");
    return out;
  }
  return null;
}

/* ── Word ────────────────────────────────────────────────── */

function decodeXml(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/** The visible text of WordprocessingML: paragraphs on their own lines, table cells joined with " | ". */
export function docxXmlToText(xml: string): string {
  const inline = (s: string) =>
    decodeXml(
      s
        .replace(/<w:tab\/>/g, "\t")
        .replace(/<w:(br|cr)\b[^>]*\/>/g, "\n")
        .replace(/<\/w:p>/g, "\n")
        .replace(/<[^>]+>/g, ""),
    );
  const body = xml
    // Deleted tracked changes, field codes and the document's tab-stop definitions are not visible text.
    .replace(/<w:del\b[^>]*>[\s\S]*?<\/w:del>/g, "")
    .replace(/<w:instrText\b[^>]*>[\s\S]*?<\/w:instrText>/g, "")
    .replace(/<w:tabs>[\s\S]*?<\/w:tabs>/g, "")
    .replace(/<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g, (_, cell: string) => `${inline(cell).replace(/\s*\n\s*/g, " ").trim()} | `)
    .replace(/ \| <\/w:tr>/g, "</w:tr>")
    .replace(/<\/w:tr>/g, "\n");
  return inline(body)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function docxToText(bytes: Uint8Array, name: string): string {
  let xml: Buffer | null;
  try {
    xml = readZipEntry(bytes, "word/document.xml");
  } catch {
    xml = null;
  }
  if (!xml) throw new AttachmentReadError(`${name} couldn't be read as a Word document. Save it again as .docx or PDF and attach that.`);
  return docxXmlToText(xml.toString("utf8"));
}

/* ── Excel ───────────────────────────────────────────────── */

function csvCell(s: string): string {
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV per sheet. Stops reading rows once over `budget` characters (`more` is then true), so a huge sheet costs little. */
async function xlsxToText(bytes: Uint8Array, name: string, budget: number): Promise<{ text: string; more: boolean }> {
  // The same zip-bomb and macro guard the inbound report route uses, before ExcelJS inflates anything.
  const verdict = inspectXlsxArchive(bytes);
  if (!verdict.ok) {
    if (verdict.reason === "macro_content") throw new AttachmentReadError(`${name} contains macros, which the assistant doesn't open. Save it as a plain .xlsx (or CSV) and attach that.`);
    throw new AttachmentReadError(`${name} couldn't be read as an Excel workbook. Save it again as .xlsx, CSV or PDF and attach that.`);
  }
  let book: Awaited<ReturnType<typeof readWorkbook>>;
  try {
    book = await readWorkbook(bytes);
  } catch {
    throw new AttachmentReadError(`${name} couldn't be read as an Excel workbook. Save it again as .xlsx, CSV or PDF and attach that.`);
  }
  const out: string[] = [];
  let used = 0;
  let more = false;
  for (const sheetName of book.sheetNames) {
    const sheet = book.sheet(sheetName);
    if (!sheet) continue;
    if (used > budget) {
      more = true;
      break;
    }
    out.push(`## Sheet: ${sheetName}`);
    used += sheetName.length + 11;
    for (let r = 1; r <= sheet.rowCount; r += 1) {
      if (used > budget) {
        more = true;
        break;
      }
      const cells: string[] = [];
      for (let c = 1; c <= sheet.columnCount; c += 1) cells.push(sheet.cell(r, c).text);
      while (cells.length && cells[cells.length - 1] === "") cells.pop();
      if (!cells.length) continue;
      const line = cells.map(csvCell).join(",");
      out.push(line);
      used += line.length + 1;
    }
    out.push("");
    used += 1;
  }
  return { text: out.join("\n").trim(), more };
}

/* ── Text ────────────────────────────────────────────────── */

function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  return new TextDecoder("utf-8").decode(bytes).replace(/^﻿/, "");
}

/* ── Entry points ────────────────────────────────────────── */

/** The text of one attachment, capped at `budget` characters, wrapped so the model knows which file it is. */
export async function attachmentToText(file: { name: string; kind: AttachmentKind; bytes: Uint8Array }, budget = MAX_FILE_TEXT_CHARS): Promise<string> {
  const { name, kind, bytes } = file;
  let text: string;
  let more = false;
  if (kind === "docx") text = docxToText(bytes, name);
  else if (kind === "xlsx") ({ text, more } = await xlsxToText(bytes, name, budget));
  else if (kind === "csv" || kind === "text") text = decodeText(bytes);
  else throw new AttachmentReadError(`${name} isn't a file the assistant reads as text.`);
  const cap = Math.max(0, budget);
  const cut = text.length > cap;
  const body =
    cut || more
      ? `${text.slice(0, cap)}\n[… the rest of ${name} (${cut ? `${(text.length - cap).toLocaleString("en-US")} more characters` : "further rows"}) was left out to keep the answer affordable. Say so if the answer depends on it.]`
      : text;
  return `[Attached file: ${name} (${LABEL[kind]}), read as text]\n${body || "(The file has no text.)"}\n[End of ${name}]`;
}

function dataUrlBytes(url: string): Uint8Array | null {
  const m = /^data:[^,]*?(;base64)?,/.exec(url);
  if (!m) return null;
  const payload = url.slice(m[0].length);
  return m[1] ? new Uint8Array(Buffer.from(payload, "base64")) : new TextEncoder().encode(decodeURIComponent(payload));
}

/**
 * Replaces every Word, Excel, CSV and text file part in the conversation with a text part holding its contents. Images
 * and PDFs are left as file parts. Throws AttachmentReadError (with a message for the person) when a file can't be read.
 */
export async function filesAsText<M extends UIMessage>(messages: M[]): Promise<M[]> {
  let remaining = MAX_REQUEST_TEXT_CHARS;
  // Newest first, so the file the person just attached gets the budget before older ones in the history.
  const out = [...messages];
  const newest = out.findLastIndex((m) => m.role === "user");
  for (let i = out.length - 1; i >= 0; i -= 1) {
    const m = out[i];
    if (m.role !== "user" || !m.parts.some((p) => p.type === "file")) continue;
    const parts: M["parts"] = [];
    let changed = false;
    for (const p of m.parts) {
      if (p.type !== "file" || !p.url) {
        parts.push(p);
        continue;
      }
      const name = p.filename || "attachment";
      const resolved = resolveAttachment(name, p.mediaType);
      if (!resolved.ok || !READ_AS_TEXT.has(resolved.kind)) {
        // An image or PDF named by its extension but sent with a generic type goes to the model with its real type.
        if (resolved.ok && resolved.mediaType !== p.mediaType) {
          parts.push({ ...p, mediaType: resolved.mediaType });
          changed = true;
        } else parts.push(p);
        continue;
      }
      let text: string;
      try {
        const bytes = dataUrlBytes(p.url);
        if (!bytes) throw new AttachmentReadError(`${name} couldn't be read. Attach it again from your device.`);
        text = await attachmentToText({ name, kind: resolved.kind, bytes }, Math.min(MAX_FILE_TEXT_CHARS, remaining));
      } catch (error) {
        // The file just attached is refused with the reason; one further back in the chat becomes a note, so the
        // person's next question isn't refused for a file they already heard about.
        if (i === newest || !(error instanceof AttachmentReadError)) throw error;
        text = `[Attached earlier: ${name}. It couldn't be read: ${error.message}]`;
      }
      remaining = Math.max(0, remaining - text.length);
      parts.push({ type: "text", text } as M["parts"][number]);
      changed = true;
    }
    if (changed) out[i] = { ...m, parts };
  }
  return out;
}
