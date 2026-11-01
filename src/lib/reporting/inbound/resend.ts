import { MAX_ATTACHMENT_BYTES, RESEND_CALL_TIMEOUT_MS } from "./limits";
import { DownloadError, safeDownload } from "./safe-download";
import type { InboundFamily } from "./config";

/** Resend's API for a received email: list attachments, then download one. Metadata (names, sizes) is data; none of it is logged. */
export interface AttachmentInfo {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number | null;
  downloadUrl: string | null;
  disposition: string | null;
}

export class ResendError extends Error {
  constructor(readonly stage: "list" | "download" | "too_large") { super(stage); this.name = "ResendError"; }
}

const API = "https://api.resend.com";
const MAX_LIST_BYTES = 1024 * 1024;
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export async function listAttachments(emailId: string, apiKey: string, fetchImpl: typeof fetch = fetch): Promise<AttachmentInfo[]> {
  const response = await fetchImpl(`${API}/emails/receiving/${encodeURIComponent(emailId)}/attachments`, {
    headers: { authorization: `Bearer ${apiKey}`, accept: "application/json" },
    signal: AbortSignal.timeout(RESEND_CALL_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!response.ok || !response.body) throw new ResendError("list");
  // The list is small; read it with a cap so a hostile or broken answer cannot fill memory.
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_LIST_BYTES) { await reader.cancel(); throw new ResendError("list"); }
    parts.push(value);
  }
  let json: { data?: Record<string, unknown>[] };
  try { json = JSON.parse(Buffer.concat(parts).toString("utf8")); } catch { throw new ResendError("list"); }
  return (Array.isArray(json.data) ? json.data : []).slice(0, 50).map((e) => ({
    id: String(e.id ?? ""),
    filename: String(e.filename ?? ""),
    contentType: String(e.content_type ?? ""),
    sizeBytes: typeof e.size === "number" ? e.size : null,
    downloadUrl: typeof e.download_url === "string" ? e.download_url : null,
    disposition: typeof e.content_disposition === "string" ? e.content_disposition : null,
  }));
}

export type Eligibility = "eligible" | "macro" | "other";

/** Which attachments could be this family's report. Macro-enabled and binary workbooks are named so they are refused, not skipped silently. */
export function classifyAttachment(a: AttachmentInfo, family: InboundFamily): Eligibility {
  const name = a.filename.trim().toLowerCase();
  const type = a.contentType.trim().toLowerCase();
  if ((a.disposition ?? "").toLowerCase() === "inline" || type.startsWith("image/") || type === "application/pdf" || name.endsWith(".pdf")) return "other";
  if (/\.(xlsm|xlsb|xltm|xltx|xla|xlam)$/.test(name) || /macroenabled|ms-excel\.sheet\.binary|vba/.test(type)) return "macro";
  if (family === "sales_totals") {
    if (name.endsWith(".xlsx") || type === XLSX_MIME) return "other"; // Sales Totals is HTML saved as .xls, never a real workbook
    return name.endsWith(".xls") || name.endsWith(".htm") || name.endsWith(".html") || type === "application/vnd.ms-excel" || type === "text/html" ? "eligible" : "other";
  }
  if (name.endsWith(".xls")) return "other";
  return type === XLSX_MIME || name.endsWith(".xlsx") ? "eligible" : "other";
}

/** Downloads one attachment through the guarded downloader (see safe-download.ts). Only fixed reason codes come back. */
export async function downloadAttachment(a: AttachmentInfo, allowedHosts: readonly string[] = [], maxBytes = MAX_ATTACHMENT_BYTES): Promise<Uint8Array> {
  if (!a.downloadUrl) throw new ResendError("download");
  if (a.sizeBytes !== null && a.sizeBytes > maxBytes) throw new ResendError("too_large");
  try {
    return await safeDownload(a.downloadUrl, { maxBytes, allowedHosts });
  } catch (error) {
    throw new ResendError(error instanceof DownloadError && error.reason === "too_large" ? "too_large" : "download");
  }
}
