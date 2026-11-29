import { createHash } from "node:crypto";
import { loadInboundConfig, type InboundConfig, type InboundFamily } from "./config";
import { verifySvixSignature } from "./svix";
import { admitDelivery } from "./gates";
import { classifyAttachment, downloadAttachment, listAttachments, ResendError, type AttachmentInfo } from "./resend";
import { inspectXlsxArchive } from "./zip-guard";
import type { OpsAlertEvent } from "@/lib/ops/alerts";
import type { IngestSession } from "./ingest-client";
import { compPayload, salesPayload, spaPayload, UnmappableReportError, type FileMeta } from "./payload";
import { MAX_ATTACHMENT_BYTES, MAX_WEBHOOK_BODY_BYTES, PARSE_TIME_BUDGET_MS } from "./limits";
import {
  COMP_PARSERS, ReportParseError, parseCompReport, parseSalesTotalsFile, parseSpaEngagementFile,
} from "../parsers";

/**
 * POST /api/reporting/inbound-email: Resend's `email.received` webhook.
 *
 * ORDER (each step is cheaper than the next, and nothing is read from an unauthenticated caller beyond the raw bytes):
 *   0. settings present and well-formed, else fail closed (503)       4. event type
 *   1. body size cap (raw text)                                        5. recipient (A2), subject and exact-sender gates
 *   2. Svix signature over the RAW body                                6. attachment: type, macro and size checks, download with cap
 *   3. JSON shape                                                      7. bytes: zip guard (xlsx) / HTML check, then parse, then ingest
 *
 * NOTHING IS LOGGED: no payload, file name, address, salon or byte, anywhere in this module. Answers are fixed words and counts.
 *
 * THE DEVELOPER IS TOLD (owner, 29 Nov 2026: "make sure we see problem first before manager see it"; Hub alerts go to Ask
 * Sunny's developer bell). Every refused, unreadable or retried report email AFTER the sender and subject gates, and
 * every ingestion the database did not accept, calls `deps.alert` with codes and counts only (the family is a fixed word).
 * Before, each of these answered 200 or 503 to Resend and nobody heard: the Reporting tab kept old figures until the
 * stale banner, 3 to 10 days later. Mail the gates turn away (spam, wrong sender) is not alerted.
 * Ignored or refused mail answers 200 (Resend would otherwise retry forever); a database outage answers 503 so Resend retries.
 */
export interface InboundDeps {
  env: Record<string, string | undefined>;
  now: () => number;
  fetchImpl?: typeof fetch;
  /** Overrides the guarded attachment download (tests). */
  download?: (attachment: AttachmentInfo, config: InboundConfig) => Promise<Uint8Array>;
  createIngest: (connectionString: string, ca: string | null) => IngestSession;
  /** The developer's alert (`lib/ops/alerts.ts` notifyOps); the route passes it. Absent: nothing is sent. Never throws here. */
  alert?: (event: OpsAlertEvent) => Promise<unknown>;
}

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const ignored = (reason: string) => json(200, { status: "ignored", reason });
const failed = (stage: string, code: string) => json(200, { status: "failed", stage, code });

const EMAIL_ID = /^[A-Za-z0-9_-]{6,80}$/;

/** Reads the body but gives up (null) the moment it passes the cap, so an oversize body is never fully buffered. */
async function readBodyCapped(request: Request, max: number): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel().catch(() => undefined); return null; }
    parts.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(parts));
}

async function withBudget<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new ReportParseError("workbook_unreadable", "time budget")), ms); })]);
  } finally { if (timer) clearTimeout(timer); }
}

export async function handleInboundEmail(request: Request, deps: InboundDeps): Promise<Response> {
  const config = loadInboundConfig(deps.env);
  if (!config) return json(503, { error: "not_configured" });

  // 1. Size, then the raw text. Content-Length is only a hint; the real length is measured.
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_WEBHOOK_BODY_BYTES) return json(413, { error: "too_large" });
  const raw = await readBodyCapped(request, MAX_WEBHOOK_BODY_BYTES);
  if (raw === null) return json(413, { error: "too_large" });

  // 2. Signature, before the body is parsed or believed. Uniform answer.
  if (!verifySvixSignature(raw, request.headers, config.webhookSecrets, deps.now())) return json(401, { error: "unauthorized" });

  // 3. Shape.
  let event: { type?: unknown; data?: Record<string, unknown> };
  try { event = JSON.parse(raw); } catch { return json(400, { error: "bad_request" }); }
  if (!event || typeof event !== "object" || Array.isArray(event)) return json(400, { error: "bad_request" });

  // 4. Event type.
  if (event.type !== "email.received") return ignored("event_type");
  const data = event.data;
  if (!data || typeof data !== "object") return json(400, { error: "bad_request" });
  const emailId = data.email_id;
  if (typeof emailId !== "string" || !EMAIL_ID.test(emailId)) return json(400, { error: "bad_request" });

  // 5. Gates: recipient (optional), subject, exact sender.
  const gate = admitDelivery(config, { from: data.from, subject: data.subject, to: data.to, receivedFor: data.received_for });
  if (!gate.admitted) return ignored(gate.reason);
  const family = gate.family;
  const tell = async (event: OpsAlertEvent) => {
    try { await deps.alert?.(event); } catch { /* an alert never changes the answer */ }
  };
  const refuse = async (stage: string, code: string) => {
    await tell({ kind: "hub_reporting_file_refused", title: "a report email could not be read", detail: `A ${family} report email was refused at ${stage} (${code}). The Reporting tab keeps the previous figures until a good file arrives.` });
    return failed(stage, code);
  };
  const skip = async (reason: string) => {
    await tell({ kind: "hub_reporting_attachment_refused", title: "a report email had no usable file", detail: `A ${family} report email from the right sender was set aside (${reason}). Nothing was read from it.` });
    return ignored(reason);
  };
  const retry = async (stage: string) => {
    await tell({ kind: "hub_reporting_retry", title: "a report email will be retried", detail: `A ${family} report email could not be finished at ${stage}; Resend will retry it. If it keeps failing, the figures stay old.` });
    return json(503, { status: "retry", stage });
  };

  // 6. Attachment selection (metadata first), refusing macro workbooks and oversize files before any download.
  let attachments: AttachmentInfo[];
  try { attachments = await listAttachments(emailId, config.resendApiKey, deps.fetchImpl); }
  catch { return await retry("list"); }
  const classes = attachments.map((a) => ({ a, c: classifyAttachment(a, family) }));
  if (classes.some((x) => x.c === "macro")) return await skip("macro_attachment");
  const eligible = classes.filter((x) => x.c === "eligible").map((x) => x.a);
  if (eligible.length === 0) return await skip("no_attachment");
  if (eligible.length > 1) return await skip("ambiguous_attachments");
  const attachment = eligible[0];
  if (attachment.sizeBytes !== null && attachment.sizeBytes > MAX_ATTACHMENT_BYTES) return await skip("too_large");

  let bytes: Uint8Array;
  try { bytes = deps.download ? await deps.download(attachment, config) : await downloadAttachment(attachment, config.attachmentHosts); }
  catch (error) {
    if (error instanceof ResendError && error.stage === "too_large") return await skip("too_large");
    return await retry("download");
  }

  // 7. Structural checks on the BYTES (the file name and declared type are never trusted), then parse.
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const meta: FileMeta = {
    sha256,
    messageId: typeof data.message_id === "string" && data.message_id.length <= 998 ? data.message_id : null,
    deliveryId: request.headers.get("svix-id")?.slice(0, 128) ?? null,
    sender: typeof data.from === "string" ? data.from.slice(0, 320) : null,
    receivedAt: new Date(deps.now()).toISOString(),
    sizeBytes: bytes.byteLength,
  };

  const payloads: unknown[] = [];
  try {
    if (family === "sales_totals") {
      payloads.push(salesPayload(parseSalesTotalsFile(bytes), meta));
    } else {
      const verdict = inspectXlsxArchive(bytes);
      if (!verdict.ok) return await refuse("archive", verdict.reason);
      if (family === "comp_report") {
        // One workbook holds three sheets; each sheet is its own parser run and its own ingestion.
        let read = 0;
        for (const parser of COMP_PARSERS) {
          try { payloads.push(compPayload(await withBudget(parseCompReport(bytes, parser.key), PARSE_TIME_BUDGET_MS), meta)); read += 1; }
          catch (error) {
            // A sheet that is simply not in this file is skipped; any other problem (drift, bad period) refuses the delivery.
            if (!(error instanceof ReportParseError) || error.code !== "unsupported_workbook") throw error;
          }
        }
        if (read === 0) return await refuse("parse", "unsupported_workbook");
        // The month-to-date sheets of one email describe the same salons on the same date: send the descriptors once (on the first payload).
        const seen = new Set<string>();
        for (const payload of payloads as { as_of: string; descriptors: unknown[] }[]) {
          if (payload.descriptors.length === 0) continue;
          if (seen.has(payload.as_of)) payload.descriptors = [];
          else seen.add(payload.as_of);
        }
      } else {
        payloads.push(spaPayload(await withBudget(parseSpaEngagementFile(bytes), PARSE_TIME_BUDGET_MS), meta));
      }
    }
  } catch (error) {
    if (error instanceof ReportParseError) return await refuse("parse", error.code);
    if (error instanceof UnmappableReportError) return await refuse("map", error.code);
    return await refuse("parse", error instanceof Error ? `unexpected_${error.name.replace(/[^A-Za-z]/g, "").slice(0, 30)}` : "unexpected");
  }

  // 8. Ingest through the one limited function; the answer is reduced to fixed words and counts.
  const session = deps.createIngest(config.ingestDbUrl, config.ingestDbCa);
  const results: { parser: string; status: string; written: number; rejected: number; skipped_blank_company?: number }[] = [];
  try {
    for (const payload of payloads) {
      const out = await session.ingest(payload);
      results.push({
        parser: String((payload as { parser_key: string }).parser_key),
        status: typeof out.status === "string" && /^[a-z_]{1,40}$/.test(out.status) ? out.status : "unknown",
        written: typeof out.rows_written === "number" ? out.rows_written : 0,
        rejected: typeof out.unmapped === "number" ? out.unmapped : 0,
        ...(typeof (payload as { skipped_blank_company?: unknown }).skipped_blank_company === "number" ? { skipped_blank_company: (payload as { skipped_blank_company: number }).skipped_blank_company } : {}),
      });
    }
  } catch {
    return await retry("ingest");
  } finally {
    await session.close().catch(() => undefined); // one short-lived connection per request, always closed
  }
  /* The database refused an ingestion, or could not map some rows to a salon: the developer hears of it. */
  const ACCEPTED = new Set(["ingested", "ingested_with_rejections", "already_ingested"]);
  const refused = results.filter((r) => !ACCEPTED.has(r.status));
  if (refused.length > 0) {
    await tell({ kind: "hub_reporting_ingest_refused", title: "a report was not saved", detail: `A ${family} report was read but the database did not save it: ${refused.map((r) => `${r.parser} ${r.status}`).sort().join(", ")}. The Reporting tab keeps the previous figures.` });
  }
  const unmapped = results.reduce((sum, r) => sum + r.rejected, 0);
  if (unmapped > 0) {
    await tell({ kind: "hub_reporting_rows_unmapped", title: "report rows matched no salon", detail: `A ${family} report was saved, but ${unmapped} row(s) matched no salon and were left out.` });
  }
  return json(200, { status: "processed", family: family satisfies InboundFamily, results });
}
