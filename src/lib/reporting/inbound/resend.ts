import { MAX_ATTACHMENT_BYTES, RESEND_CALL_TIMEOUT_MS } from "./limits";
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
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export async function listAttachments(emailId: string, apiKey: string, fetchImpl: typeof fetch = fetch): Promise<AttachmentInfo[]> {
  const response = await fetchImpl(`${API}/emails/receiving/${encodeURIComponent(emailId)}/attachments`, {
    headers: { authorization: `Bearer ${apiKey}`, accept: "application/json" },
    signal: AbortSignal.timeout(RESEND_CALL_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!response.ok) throw new ResendError("list");
  const json = (await response.json()) as { data?: Record<string, unknown>[] };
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

/** Only https, no credentials in the URL, no IP literal or localhost: the address comes from Resend, but is still checked. */
export function downloadUrlAllowed(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password) return false;
    const host = url.hostname.toLowerCase();
    return !(host === "localhost" || /^\d+(\.\d+){3}$/.test(host) || host.includes(":") || host.endsWith(".local") || host.endsWith(".internal"));
  } catch { return false; }
}

/** Streams the file and stops the moment it passes the limit; never buffers more than limit + one chunk. */
export async function downloadAttachment(a: AttachmentInfo, fetchImpl: typeof fetch = fetch, maxBytes = MAX_ATTACHMENT_BYTES): Promise<Uint8Array> {
  if (!a.downloadUrl || !downloadUrlAllowed(a.downloadUrl)) throw new ResendError("download");
  if (a.sizeBytes !== null && a.sizeBytes > maxBytes) throw new ResendError("too_large");
  const response = await fetchImpl(a.downloadUrl, { signal: AbortSignal.timeout(RESEND_CALL_TIMEOUT_MS), cache: "no-store" });
  if (!response.ok || !response.body) throw new ResendError("download");
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) { await response.body.cancel(); throw new ResendError("too_large"); }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > maxBytes) { await reader.cancel(); throw new ResendError("too_large"); }
    chunks.push(value);
  }
  const out = new Uint8Array(received);
  let at = 0;
  for (const chunk of chunks) { out.set(chunk, at); at += chunk.byteLength; }
  return out;
}
