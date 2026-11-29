/**
 * What the Leadership Assistant accepts as an attachment, shared by the composer (browser) and the assistant route (server).
 * Matches Ask Sunny / Ask Bubbles' chat: images and PDFs go to the model as they are (Claude reads them natively); Word
 * (.docx), Excel (.xlsx), CSV and text/Markdown are read into text on the server (file-text.server.ts). Old binary Word and
 * Excel files (.doc, .xls) are refused with a message saying how to re-save them.
 */

export const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export type AttachmentKind = "image" | "pdf" | "docx" | "xlsx" | "csv" | "text";

/** Media type sent for each file extension (browsers often give no type, or a wrong one, for .md, .csv and Office files). */
const BY_EXTENSION: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  pdf: "application/pdf",
  docx: DOCX_TYPE,
  xlsx: XLSX_TYPE,
  csv: "text/csv",
  txt: "text/plain",
  md: "text/markdown",
  markdown: "text/markdown",
};

const KIND_BY_TYPE: Record<string, AttachmentKind> = {
  "image/png": "image",
  "image/jpeg": "image",
  "image/jpg": "image",
  "image/gif": "image",
  "image/webp": "image",
  "application/pdf": "pdf",
  [DOCX_TYPE]: "docx",
  [XLSX_TYPE]: "xlsx",
  "text/csv": "csv",
  "text/plain": "text",
  "text/markdown": "text",
  "text/x-markdown": "text",
};

/** The file picker's accept list: media types plus extensions, so .md and .csv are offered on every platform. */
export const ATTACH_ACCEPT = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "application/pdf",
  DOCX_TYPE,
  XLSX_TYPE,
  "text/csv",
  "text/plain",
  "text/markdown",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".pdf",
  ".docx",
  ".xlsx",
  ".csv",
  ".txt",
  ".md",
].join(",");

/** The kinds the server turns into text for the model (everything except images and PDFs). */
export const READ_AS_TEXT: ReadonlySet<AttachmentKind> = new Set(["docx", "xlsx", "csv", "text"]);

/* Wording matches Ask Sunny / Ask Bubbles (lib/attachments/file-parts.ts there), so a manager sees the same sentence in all three apps. */
export const UNSUPPORTED_MESSAGE = "only images (PNG, JPG, GIF, WebP), PDFs, Word (.docx), Excel (.xlsx) and text files can be attached.";
export const oldWordMessage = (name: string) => `${name} is an older Word file (.doc), which can't be read. Re-save it as .docx or PDF and attach it again.`;
export const oldExcelMessage = (name: string) => `${name} is an older Excel file (.xls), which can't be read. Re-save it as .xlsx or PDF and attach it again.`;

export type ResolvedAttachment = { ok: true; mediaType: string; kind: AttachmentKind } | { ok: false; problem: string };

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/**
 * The media type and kind of an attachment, from its name and the type the browser (or client) gave it. An image or PDF
 * type is kept as it is (unchanged behaviour); otherwise the extension decides, since a .csv from Windows arrives as
 * application/vnd.ms-excel and a .md often with no type at all.
 */
export function resolveAttachment(name: string, type: string | undefined): ResolvedAttachment {
  const given = (type ?? "").toLowerCase().split(";")[0].trim();
  const givenKind = KIND_BY_TYPE[given];
  if (givenKind === "image" || givenKind === "pdf") return { ok: true, mediaType: given, kind: givenKind };
  const ext = extensionOf(name);
  if (ext === "doc") return { ok: false, problem: oldWordMessage(name) };
  if (ext === "xls") return { ok: false, problem: oldExcelMessage(name) };
  const byExt = BY_EXTENSION[ext];
  if (byExt) return { ok: true, mediaType: byExt, kind: KIND_BY_TYPE[byExt] };
  if (givenKind) return { ok: true, mediaType: given === "text/x-markdown" ? "text/markdown" : given, kind: givenKind };
  if (given === "application/msword") return { ok: false, problem: oldWordMessage(name) };
  if (given === "application/vnd.ms-excel") return { ok: false, problem: oldExcelMessage(name) };
  return { ok: false, problem: `${name}: ${UNSUPPORTED_MESSAGE}` };
}
