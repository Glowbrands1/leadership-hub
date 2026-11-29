// The webhook handler end to end with fakes for Resend and the database. Synthetic data only.
import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { handleInboundEmail, type InboundDeps } from "./handler";
import { loadInboundConfig } from "./config";
import { verifySvixSignature } from "./svix";
import { admitDelivery, extractAddress } from "./gates";
import { classifyAttachment, ResendError } from "./resend";
import { checkDownloadUrl } from "./safe-download";
import { IngestUnavailableError } from "./ingest-client";
import { neutralizeText } from "./payload";
import { buildCompWorkbook } from "../__fixtures__/comp-workbook";
import { buildCombinedWorkbook, buildRollingWorkbook, buildYtdWorkbook } from "../__fixtures__/comp-ytd-rolling-workbooks";
import { salesFixtureBytes } from "../__fixtures__/sales-totals-html";
import { buildSpaWorkbook } from "../__fixtures__/spa-workbook";
import type { OpsAlertEvent } from "@/lib/ops/alerts";
import { MACRO_CONTENT_TYPES, makeZip } from "../__fixtures__/zip";

const SECRET_RAW = Buffer.from("synthetic-test-signing-key-0123456789");
const SECRET = `whsec_${SECRET_RAW.toString("base64")}`;
const NOW = Date.parse("2026-11-01T12:00:00Z");
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const ENV = {
  REPORTING_RESEND_WEBHOOK_SECRET: SECRET,
  REPORTING_RESEND_API_KEY: "re_synthetic_key",
  REPORTING_INGEST_DB_URL: "postgresql://reporting_ingest.projref:synthetic-pw@pooler.example.test:6543/postgres?sslmode=require",
  REPORTING_FAMILIES_ENABLED: "comp_report,sales_totals,spa_engagement",
  REPORTING_APPROVED_SENDERS: "comp@example.test",
  REPORTING_SALES_TOTALS_SENDERS: "sales@example.test",
  REPORTING_SPA_ENGAGEMENT_SENDERS: "spa@example.test",
};

function signedRequest(body: unknown, opts: { secret?: Buffer; id?: string; ts?: number; header?: string } = {}) {
  const raw = typeof body === "string" ? body : JSON.stringify(body);
  const id = opts.id ?? "msg_synthetic1";
  const ts = String(opts.ts ?? Math.floor(NOW / 1000));
  const sig = createHmac("sha256", opts.secret ?? SECRET_RAW).update(`${id}.${ts}.${raw}`).digest("base64");
  return new Request("https://hub.example.test/api/reporting/inbound-email", {
    method: "POST", body: raw,
    headers: { "svix-id": id, "svix-timestamp": ts, "svix-signature": opts.header ?? `v1,${sig}`, "content-type": "application/json" },
  });
}

const eventFor = (over: Record<string, unknown> = {}) => ({
  type: "email.received",
  data: { email_id: "em_synthetic_0001", from: "Elliot Synthetic <comp@example.test>", to: ["inbox@example.test"], subject: "Comp Report 2026 08 30", message_id: "<m1@example.test>", ...over },
});

interface Harness { deps: InboundDeps; payloads: Record<string, unknown>[]; calls: string[]; closed: { count: number } }
function harness(file: { bytes: Uint8Array; filename: string; contentType: string; size?: number } | null, opts: { env?: Record<string, string | undefined>; ingestFails?: boolean; listFails?: boolean; extra?: unknown[]; downloadError?: "too_large" | "download" } = {}): Harness {
  const payloads: Record<string, unknown>[] = [];
  const calls: string[] = [];
  const closed = { count: 0 };
  const fetchImpl = (async (url: string | URL | Request) => {
    const u = String(url);
    calls.push(u.includes("/attachments") ? "list" : "download");
    if (u.includes("/attachments")) {
      if (opts.listFails) return new Response("no", { status: 500 });
      const data = file ? [{ id: "a1", filename: file.filename, content_type: file.contentType, size: file.size ?? file.bytes.length, download_url: "https://files.example.test/a1" }, ...(opts.extra ?? [])] : [];
      return Response.json({ data });
    }
    throw new Error("the handler must download through deps.download, never fetch");
  }) as typeof fetch;
  const deps: InboundDeps = {
    env: opts.env ?? ENV, now: () => NOW, fetchImpl,
    download: async () => {
      calls.push("download");
      if (opts.downloadError) throw new ResendError(opts.downloadError);
      return file!.bytes;
    },
    createIngest: () => {
      closed.count += 0;
      return {
        ingest: async (payload) => {
          if (opts.ingestFails) throw new IngestUnavailableError();
          payloads.push(payload as Record<string, unknown>);
          return { status: "ingested", rows_written: (payload as { rows: unknown[] }).rows.length, unmapped: 0 };
        },
        close: async () => { closed.count += 1; },
      };
    },
  };
  return { deps, payloads, calls, closed };
}

const compFile = async () => ({ bytes: await buildCompWorkbook(), filename: "Comp Report 2026 08 30.xlsx", contentType: XLSX });
const salesFile = () => ({ bytes: salesFixtureBytes(), filename: "SalesTotals.xls", contentType: "application/vnd.ms-excel" });
const body = async (r: Response) => (await r.json()) as Record<string, unknown>;

afterEach(() => vi.restoreAllMocks());

describe("fail closed on settings", () => {
  const cases: [string, string | undefined][] = [
    ["REPORTING_RESEND_WEBHOOK_SECRET", undefined], ["REPORTING_RESEND_API_KEY", ""], ["REPORTING_INGEST_DB_URL", undefined],
    ["REPORTING_FAMILIES_ENABLED", ""], ["REPORTING_APPROVED_SENDERS", undefined], ["REPORTING_SALES_TOTALS_SENDERS", " "],
    ["REPORTING_SPA_ENGAGEMENT_SENDERS", undefined],
    ["REPORTING_INGEST_DB_URL", "postgresql://u:p@h:5432/postgres"], // no TLS requirement
    ["REPORTING_INGEST_DB_URL", "https://example.test/x?sslmode=require"], // not a postgres URL
    ["REPORTING_FAMILIES_ENABLED", "comp_report,bed_usage"], // a family that stays off
    ["REPORTING_SALES_TOTALS_SUBJECTS", "ok words, ab"], // fragment too short
    ["REPORTING_COMP_REPORT_SUBJECTS", "x".repeat(81)], // fragment too long
    ["REPORTING_SPA_ENGAGEMENT_SUBJECTS", "fine words, bad\u0007bell"], // control character
  ];
  it.each(cases)("%s = %j: answers 503 and ingests nothing, even for a correctly signed request", async (name, value) => {
    const h = harness(await compFile(), { env: { ...ENV, [name]: value } });
    const res = await handleInboundEmail(signedRequest(eventFor()), h.deps);
    expect(res.status).toBe(503);
    expect(await body(res)).toEqual({ error: "not_configured" });
    expect(h.payloads).toHaveLength(0);
    expect(h.calls).toHaveLength(0);
  });
  it("subject overrides are optional, trimmed, lower-cased and ADDED to the built-in words", () => {
    const none = loadInboundConfig(ENV)!;
    expect(none.extraSubjects).toEqual({ comp_report: [], sales_totals: [], spa_engagement: [] });
    const config = loadInboundConfig({ ...ENV, REPORTING_SALES_TOTALS_SUBJECTS: " Daily  Sales Summary , ,Store Sales Recap" })!;
    expect(config.extraSubjects.sales_totals).toEqual(["daily sales summary", "store sales recap"]);
    const sender = { from: "sales@example.test", to: [] };
    expect(admitDelivery(config, { ...sender, subject: "Sales Totals" })).toEqual({ admitted: true, family: "sales_totals" }); // default still works
    expect(admitDelivery(config, { ...sender, subject: "FW: Daily Sales  Summary - Nov 2" })).toEqual({ admitted: true, family: "sales_totals" });
    expect(admitDelivery(none, { ...sender, subject: "Daily Sales Summary" })).toMatchObject({ admitted: false, reason: "no_matching_subject" });
  });
  it("an added subject never lets a sender file another family's report", () => {
    const config = loadInboundConfig({ ...ENV, REPORTING_SALES_TOTALS_SUBJECTS: "daily sales summary" })!;
    // the Comp Report sender (not approved for Sales Totals) using the new Sales Totals words is refused
    expect(admitDelivery(config, { from: "comp@example.test", subject: "Daily Sales Summary", to: [] })).toMatchObject({ admitted: false, reason: "unknown_sender" });
    // and a Sales Totals sender with a Comp Report subject cannot file a Comp Report
    expect(admitDelivery(config, { from: "sales@example.test", subject: "Comp Report", to: [] })).toMatchObject({ admitted: false, reason: "unknown_sender" });
  });
  it("a family left out of REPORTING_FAMILIES_ENABLED does not need senders", () => {
    expect(loadInboundConfig({ ...ENV, REPORTING_FAMILIES_ENABLED: "sales_totals", REPORTING_APPROVED_SENDERS: undefined, REPORTING_SPA_ENGAGEMENT_SENDERS: undefined })).not.toBeNull();
  });
});

describe("signature first", () => {
  it("answers 401 to a forged, unsigned, stale, future, wrong-secret or garbled signature before reading anything else", async () => {
    const h = harness(await compFile());
    const bad: Request[] = [
      signedRequest(eventFor(), { secret: Buffer.from("another-secret-entirely-000000000000") }),
      signedRequest(eventFor(), { ts: Math.floor(NOW / 1000) - 600 }),
      signedRequest(eventFor(), { ts: Math.floor(NOW / 1000) + 600 }),
      signedRequest(eventFor(), { header: "v1,AAAA" }),
      signedRequest(eventFor(), { header: "v2,abc" }),
      new Request("https://hub.example.test/x", { method: "POST", body: JSON.stringify(eventFor()) }),
      signedRequest("not json at all", { secret: Buffer.from("zzz") }),
    ];
    for (const req of bad) {
      const res = await handleInboundEmail(req, h.deps);
      expect(res.status).toBe(401);
      expect(await body(res)).toEqual({ error: "unauthorized" });
    }
    expect(h.calls).toHaveLength(0);
  });

  it("a tampered body fails; a rotated (two-secret, two-signature) setup passes", async () => {
    const req = signedRequest(eventFor());
    const raw = await req.clone().text();
    const headers = req.headers;
    expect(verifySvixSignature(raw, headers, [SECRET], NOW)).toBe(true);
    expect(verifySvixSignature(raw + " ", headers, [SECRET], NOW)).toBe(false);
    const old = Buffer.from("old-secret-key-0123456789abcdef");
    const oldSig = createHmac("sha256", old).update(`msg_synthetic1.${Math.floor(NOW / 1000)}.${raw}`).digest("base64");
    const both = new Headers({ "svix-id": "msg_synthetic1", "svix-timestamp": String(Math.floor(NOW / 1000)), "svix-signature": `v1,${oldSig} ${headers.get("svix-signature")}` });
    expect(verifySvixSignature(raw, both, [`whsec_${old.toString("base64")}`], NOW)).toBe(true);
    expect(verifySvixSignature(raw, both, [SECRET], NOW)).toBe(true);
    expect(verifySvixSignature(raw, both, ["whsec_" + Buffer.from("third").toString("base64")], NOW)).toBe(false);
  });

  it("refuses an oversize body (413) before checking the signature", async () => {
    const h = harness(await compFile());
    const res = await handleInboundEmail(new Request("https://hub.example.test/x", { method: "POST", body: "x".repeat(300_000) }), h.deps);
    expect(res.status).toBe(413);
  });
});

describe("event, sender and subject gates", () => {
  it("drops other events, unknown senders and unrelated subjects with a uniform 200 and never downloads", async () => {
    const h = harness(await compFile());
    for (const req of [
      signedRequest({ type: "email.delivered", data: {} }),
      signedRequest(eventFor({ from: "stranger@example.test" })),
      signedRequest(eventFor({ from: "comp@example.test.evil.test" })),
      signedRequest(eventFor({ from: "comp@example.test, other@example.test" })),
      signedRequest(eventFor({ subject: "Quarterly newsletter" })),
      signedRequest(eventFor({ from: "sales@example.test" })), // right address, wrong family's subject
    ]) {
      const res = await handleInboundEmail(req, h.deps);
      expect(res.status).toBe(200);
      expect((await body(res)).status).toBe("ignored");
    }
    expect(h.calls).toHaveLength(0);
  });

  it("matches sender by exact address only, no domain wildcard", () => {
    const config = loadInboundConfig(ENV)!;
    expect(extractAddress("Name <A@B.test>")).toBe("a@b.test");
    expect(extractAddress("a@b.test, c@d.test")).toBeNull();
    expect(admitDelivery(config, { from: "COMP@example.test", subject: "RE: comp  report", to: [] })).toEqual({ admitted: true, family: "comp_report" });
    expect(admitDelivery(config, { from: "x@example.test", subject: "Comp Report", to: [] })).toMatchObject({ admitted: false, reason: "unknown_sender" });
  });

  it("with an expected recipient (fallback A2), mail addressed elsewhere is ignored", async () => {
    const h = harness(await compFile(), { env: { ...ENV, REPORTING_EXPECTED_RECIPIENT: "hub-reports@example.test" } });
    expect((await body(await handleInboundEmail(signedRequest(eventFor()), h.deps))).reason).toBe("wrong_recipient");
    const ok = await handleInboundEmail(signedRequest(eventFor({ to: ["Hub <hub-reports@example.test>"] })), h.deps);
    expect((await body(ok)).status).toBe("processed");
  });
});

describe("attachments", () => {
  it("ingests a Comp Report workbook sheet by sheet; YTD and rolling are skipped only when the sheet is absent", async () => {
    const h = harness(await compFile());
    const res = await handleInboundEmail(signedRequest(eventFor()), h.deps);
    expect(res.status).toBe(200);
    const out = await body(res);
    expect(out.status).toBe("processed");
    expect(h.payloads).toHaveLength(1); // the file holds the MTD sheet only
    expect(h.payloads[0]).toMatchObject({ family: "comp_report", as_of: "2026-08-30", size_bytes: expect.any(Number) });
  });

  it("refuses a macro attachment by name or type, a too-large one, none, and ambiguity, without downloading", async () => {
    const base = await compFile();
    for (const [file, reason] of [
      [{ ...base, filename: "Report.xlsm" }, "macro_attachment"],
      [{ ...base, contentType: "application/vnd.ms-excel.sheet.macroEnabled.12" }, "macro_attachment"],
      [{ ...base, size: 21 * 1024 * 1024 }, "too_large"],
      [{ ...base, filename: "notes.pdf", contentType: "application/pdf" }, "no_attachment"],
    ] as const) {
      const h = harness(file);
      const out = await body(await handleInboundEmail(signedRequest(eventFor()), h.deps));
      expect(out).toMatchObject({ status: "ignored", reason });
      expect(h.calls).not.toContain("download");
    }
    const two = harness(base, { extra: [{ id: "a2", filename: "Other.xlsx", content_type: XLSX, size: 10, download_url: "https://files.example.test/a2" }] });
    expect((await body(await handleInboundEmail(signedRequest(eventFor()), two.deps))).reason).toBe("ambiguous_attachments");
  });

  it("a download that exceeds the cap is refused (ignored), one that fails is retried (503)", async () => {
    const big = { bytes: new Uint8Array(1), filename: "x.xlsx", contentType: XLSX, size: 1000 };
    const h = harness(big, { downloadError: "too_large" });
    expect((await body(await handleInboundEmail(signedRequest(eventFor()), h.deps))).reason).toBe("too_large");
    expect(h.payloads).toHaveLength(0);
    expect((await handleInboundEmail(signedRequest(eventFor()), harness(big, { downloadError: "download" }).deps)).status).toBe(503);
  });

  it("refuses a zip bomb and an .xlsm disguised as .xlsx with a fixed code", async () => {
    const bomb = makeZip([{ name: "[Content_Types].xml", data: Buffer.from("<Types/>") }, { name: "xl/workbook.xml", data: Buffer.from("<w/>") }, { name: "xl/worksheets/sheet1.xml", data: Buffer.alloc(80 * 1024 * 1024, 0x61) }]);
    const h = harness({ bytes: bomb, filename: "Comp Report.xlsx", contentType: XLSX });
    expect(await body(await handleInboundEmail(signedRequest(eventFor()), h.deps))).toEqual({ status: "failed", stage: "archive", code: expect.stringMatching(/^(ratio_too_high|entry_too_large)$/) });
    const xlsm = makeZip([{ name: "[Content_Types].xml", data: MACRO_CONTENT_TYPES }, { name: "xl/workbook.xml", data: Buffer.from("<w/>") }]);
    const h2 = harness({ bytes: xlsm, filename: "Comp Report.xlsx", contentType: XLSX });
    expect(await body(await handleInboundEmail(signedRequest(eventFor()), h2.deps))).toEqual({ status: "failed", stage: "archive", code: "macro_content" });
    expect(h.payloads.length + h2.payloads.length).toBe(0);
  });

  it("decides the type from the bytes: an HTML file named .xlsx and a workbook named .xls are both refused", async () => {
    const html = harness({ bytes: salesFixtureBytes(), filename: "Comp Report.xlsx", contentType: XLSX });
    expect((await body(await handleInboundEmail(signedRequest(eventFor()), html.deps))).stage).toBe("archive");
    const wb = harness({ bytes: await buildCompWorkbook(), filename: "SalesTotals.xls", contentType: "application/vnd.ms-excel" });
    const out = await body(await handleInboundEmail(signedRequest(eventFor({ from: "sales@example.test", subject: "Sales Totals for Fixture" })), wb.deps));
    expect(out).toMatchObject({ status: "failed", stage: "parse" });
  });

  it("answers 503 (Resend retries) when the attachment list or the database is unavailable", async () => {
    expect((await handleInboundEmail(signedRequest(eventFor()), harness(await compFile(), { listFails: true }).deps)).status).toBe(503);
    expect((await handleInboundEmail(signedRequest(eventFor()), harness(await compFile(), { ingestFails: true }).deps)).status).toBe(503);
  });
});

describe("families", () => {
  it("Comp Report: the YTD and rolling sheets are ingested when present, each as its own run", async () => {
    for (const [bytes, window] of [[await buildYtdWorkbook(), "ytd"], [await buildRollingWorkbook(), "rolling"]] as const) {
      const h = harness({ bytes, filename: "Comp Report.xlsx", contentType: XLSX });
      expect((await body(await handleInboundEmail(signedRequest(eventFor()), h.deps))).status).toBe("processed");
      const rows = h.payloads[0].rows as { window: string }[];
      expect(new Set(rows.map((r) => r.window))).toEqual(new Set([window]));
    }
  });

  it("Rank/Quintile-style descriptors ride with the rolling sheet too (Sunny's newer workbook has only that one) and never with YTD", async () => {
    const roll = harness({ bytes: await buildRollingWorkbook(), filename: "Comp Report.xlsx", contentType: XLSX });
    await handleInboundEmail(signedRequest(eventFor()), roll.deps);
    const rolling = roll.payloads[0] as { descriptors: { salon_number: string; values: Record<string, unknown> }[] };
    expect(rolling.descriptors.map((d) => d.salon_number).sort()).toEqual(["0033", "0468", "1207"]);
    expect(Object.keys(rolling.descriptors[0].values).every((k) => !["district", "region", "manager"].includes(k))).toBe(true);
    const ytd = harness({ bytes: await buildYtdWorkbook(), filename: "Comp Report.xlsx", contentType: XLSX });
    await handleInboundEmail(signedRequest(eventFor()), ytd.deps);
    expect((ytd.payloads[0] as { descriptors: unknown[] }).descriptors).toEqual([]);
  });

  it("a workbook with all three sheets: three ingestions, descriptors sent once for the date (on the first), none on YTD", async () => {
    const h = harness({ bytes: await buildCombinedWorkbook(), filename: "Comp Report.xlsx", contentType: XLSX });
    const out = await body(await handleInboundEmail(signedRequest(eventFor()), h.deps));
    expect(out.status).toBe("processed");
    const payloads = h.payloads as { parser_key: string; as_of: string; descriptors: unknown[]; rows: { window: string }[] }[];
    expect(payloads.map((p) => p.rows[0].window)).toEqual(["mtd", "rolling", "ytd"]);
    expect(payloads.map((p) => p.descriptors.length > 0)).toEqual([true, false, false]); // mtd and rolling share the date: sent once
  });

  it("Sales Totals (HTML as .xls): daily and mtd rows, summary groups with counts, salon names only as match keys", async () => {
    const h = harness(salesFile());
    const res = await handleInboundEmail(signedRequest(eventFor({ from: "sales@example.test", subject: "Sales Totals for Fixture" })), h.deps);
    expect((await body(res)).status).toBe("processed");
    const p = h.payloads[0] as { family: string; as_of: string; rows: Record<string, unknown>[] };
    expect(p).toMatchObject({ family: "sales_totals", as_of: "2026-09-02" });
    expect(p.rows.some((r) => r.group === "all_salons" && r.salon_count === 12)).toBe(true);
    expect(p.rows.filter((r) => r.store_name).every((r) => typeof r.company === "string" && r.company.length > 0)).toBe(true); // name + company are the key
    expect(p.rows.some((r) => r.store_name === "Fixture Alpha" && r.company === "STC Franchisees" && r.metric === "grand_total" && r.window === "daily" && r.value === 700.11)).toBe(true);
  });

  it("Spa Engagement: salons of every company, salon numbers as keys, no manager names anywhere", async () => {
    const h = harness({ bytes: await buildSpaWorkbook(), filename: "Spa.xlsx", contentType: XLSX });
    const res = await handleInboundEmail(signedRequest(eventFor({ from: "spa@example.test", subject: "Spa Sessions per Unique Tanner per Spa Bed (2026 09 01)" })), h.deps);
    expect((await body(res)).status).toBe("processed");
    const p = h.payloads[0] as { rows: Record<string, unknown>[] };
    expect(new Set(p.rows.map((r) => r.salon_number))).toEqual(new Set(["0307", "0312", "0468", "0101", "0102"])); // both companies; the salon map decides
    expect(JSON.stringify(p)).not.toMatch(/Fixture, (Manager|Regional)|Dunmore|Eastmoor/);
  });

  it("Spa: the answer carries the skipped-blank-company count in fixed words (0 when none)", async () => {
    const h = harness({ bytes: await buildSpaWorkbook(), filename: "Spa.xlsx", contentType: XLSX });
    const out = await body(await handleInboundEmail(signedRequest(eventFor({ from: "spa@example.test", subject: "Spa Sessions per Unique Tanner per Spa Bed" })), h.deps));
    expect((out.results as { skipped_blank_company: number }[])[0].skipped_blank_company).toBe(0);
    expect((h.payloads[0] as { skipped_blank_company: number }).skipped_blank_company).toBe(0);
  });

  it("never sends manager names (district/region) or other free text from the Comp file", async () => {
    const h = harness({ bytes: await buildCompWorkbook({ withManagerNames: true, withHostileCells: true }), filename: "Comp Report.xlsx", contentType: XLSX });
    await handleInboundEmail(signedRequest(eventFor()), h.deps);
    const text = JSON.stringify(h.payloads[0]);
    expect(text).not.toMatch(/Fixture, (Dana|Robin)/);
    const descriptors = (h.payloads[0] as { descriptors: { values: Record<string, unknown> }[] }).descriptors;
    for (const d of descriptors) expect(Object.keys(d.values).every((k) => !["district", "region", "manager"].includes(k))).toBe(true);
    // The hostile text is kept as inert data: a leading apostrophe defuses it, and no sent string starts with a formula character.
    expect(descriptors.flatMap((d) => Object.values(d.values)).filter((v) => typeof v === "string").every((v) => !/^[=+\-@]/.test(v as string))).toBe(true);
    expect(JSON.stringify(descriptors)).toContain("'=cmd");
    // The 777.5 came from a formula's CACHED value; nothing was evaluated.
    expect((h.payloads[0] as { rows: { value: number }[] }).rows[0].value).toBe(777.5);
  });

  it("a family left off is ignored even for an approved sender", async () => {
    const h = harness(await compFile(), { env: { ...ENV, REPORTING_FAMILIES_ENABLED: "sales_totals" } });
    expect((await body(await handleInboundEmail(signedRequest(eventFor()), h.deps))).reason).toBe("family_off");
  });
});

describe("hardening", () => {
  it("never buffers an oversize webhook body: a chunked body past the cap is refused (413) with no Content-Length to warn us", async () => {
    const h = harness(await compFile());
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({ pull(controller) { sent += 64 * 1024; controller.enqueue(new Uint8Array(64 * 1024)); if (sent > 50 * 1024 * 1024) controller.close(); } });
    const res = await handleInboundEmail(new Request("https://hub.example.test/x", { method: "POST", body: stream, duplex: "half" } as RequestInit), h.deps);
    expect(res.status).toBe(413);
    expect(sent).toBeLessThan(2 * 1024 * 1024); // stopped reading almost immediately
  });

  it("closes its one database connection after every request, success or failure", async () => {
    const ok = harness(await compFile());
    await handleInboundEmail(signedRequest(eventFor()), ok.deps);
    expect(ok.closed.count).toBe(1);
    const bad = harness(await compFile(), { ingestFails: true });
    await handleInboundEmail(signedRequest(eventFor()), bad.deps);
    expect(bad.closed.count).toBe(1);
  });

  it("uses the attachment's file name for nothing but a type check: a traversal name changes nothing", async () => {
    const h = harness({ bytes: await buildCompWorkbook(), filename: "../../etc/passwd/../Comp Report.XLSX", contentType: XLSX });
    expect((await body(await handleInboundEmail(signedRequest(eventFor()), h.deps))).status).toBe("processed");
    expect(JSON.stringify(h.payloads[0])).not.toMatch(/passwd|\.\.\//);
  });

  it("decides by bytes, not by content type: a PDF or zip disguised with the right type and name is refused", async () => {
    const disguised = harness({ bytes: new TextEncoder().encode("%PDF-1.7 not a workbook"), filename: "Comp Report.xlsx", contentType: XLSX });
    expect(await body(await handleInboundEmail(signedRequest(eventFor()), disguised.deps))).toMatchObject({ status: "failed", stage: "archive", code: "not_a_zip" });
  });
});

describe("no payload, name or byte is ever logged or echoed", () => {
  it("writes nothing to the console and echoes none of the file's content, across success and failure paths", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const outputs: string[] = [];
    const runs: Request[] = [signedRequest(eventFor()), signedRequest(eventFor({ from: "bad@example.test" })), signedRequest("garbage", { ts: 1 })];
    for (const file of [await compFile(), salesFile(), { bytes: new Uint8Array([1, 2, 3]), filename: "Comp Report.xlsx", contentType: XLSX }]) {
      for (const req of runs.map((r) => r.clone())) outputs.push(await (await handleInboundEmail(req, harness(file).deps)).text());
    }
    outputs.push(await (await handleInboundEmail(signedRequest(eventFor()), harness(await compFile(), { ingestFails: true }).deps)).text());
    const written = [...spies.flatMap((s) => s.mock.calls), ...stdout.mock.calls, ...stderr.mock.calls];
    expect(written).toHaveLength(0);
    for (const text of outputs) expect(text).not.toMatch(/Fixture|Alpha|Elliot|example\.test|comp@|0468|1207|Comp Report 2026/);
  });
});

describe("helpers", () => {
  it("neutralises formula starters and control characters", () => {
    expect(neutralizeText("=1+1")).toBe("'=1+1");
    expect(neutralizeText("  @SUM(A1) ")).toBe("'@SUM(A1)");
    expect(neutralizeText("-cmd")).toBe("'-cmd");
    expect(neutralizeText("a\u0000b\tc")).toBe("a b c");
    expect(neutralizeText("x".repeat(500)).length).toBe(120);
  });
  it("only downloads from https host names, never an IP, localhost, a port, credentials, or a host off the allow-list", () => {
    for (const bad of ["http://files.example.test/a", "https://127.0.0.1/a", "https://169.254.169.254/latest", "https://localhost/a", "https://u:p@files.example.test/a", "https://[::1]/a", "ftp://x/y", "not a url", "https://files.example.test:8443/a", "https://intranet/a", "https://x.internal/a", "https://x.local/a"]) expect(checkDownloadUrl(bad), bad).toBeNull();
    expect(checkDownloadUrl("https://files.example.test/a")).not.toBeNull();
    expect(checkDownloadUrl("https://files.example.test/a", [".example.test"])).not.toBeNull();
    expect(checkDownloadUrl("https://files.example.test/a", ["other.test", ".other.test"])).toBeNull();
    expect(checkDownloadUrl("https://evilexample.test/a", [".example.test"])).toBeNull();
  });
  it("classifies attachments: macro workbooks are named, Sales Totals is never a real workbook", () => {
    const a = (filename: string, contentType = "") => ({ id: "1", filename, contentType, sizeBytes: 1, downloadUrl: "x", disposition: null });
    expect(classifyAttachment(a("r.xlsm"), "comp_report")).toBe("macro");
    expect(classifyAttachment(a("r.xlsb"), "spa_engagement")).toBe("macro");
    expect(classifyAttachment(a("r.xlsx"), "sales_totals")).toBe("other");
    expect(classifyAttachment(a("r.xls"), "sales_totals")).toBe("eligible");
    expect(classifyAttachment(a("r.xls"), "comp_report")).toBe("other");
    expect(classifyAttachment(a("r.XLSX"), "comp_report")).toBe("eligible");
  });
});

/**
 * Owner, 29 Nov 2026: "make sure we see problem first before manager see it". A real report email that is refused,
 * set aside or retried, and an ingestion the database refused, tells the developer (deps.alert: Ask Sunny's bell). Mail
 * the gates turn away, and a good delivery, tell nobody. Codes and counts only.
 */
describe("the developer hears of a report the managers would otherwise see go stale", () => {
  function withAlerts(h: Harness, ingest?: Record<string, unknown>) {
    const alerts: OpsAlertEvent[] = [];
    const deps: InboundDeps = { ...h.deps, alert: async (event) => { alerts.push(event); } };
    if (ingest) deps.createIngest = () => ({ ingest: async () => ingest, close: async () => undefined });
    return { deps, alerts };
  }

  it("a good delivery and mail from the wrong sender alert nobody", async () => {
    const good = withAlerts(harness(await compFile()));
    await handleInboundEmail(signedRequest(eventFor()), good.deps);
    const stranger = withAlerts(harness(await compFile()));
    await handleInboundEmail(signedRequest(eventFor({ from: "bad@example.test" })), stranger.deps);
    expect([...good.alerts, ...stranger.alerts]).toEqual([]);
  });

  it("a file that cannot be read is refused AND the developer is told, with the code", async () => {
    const { deps, alerts } = withAlerts(harness({ bytes: new TextEncoder().encode("%PDF-1.7 not a workbook"), filename: "Comp Report.xlsx", contentType: XLSX }));
    expect(await body(await handleInboundEmail(signedRequest(eventFor()), deps))).toMatchObject({ status: "failed", stage: "archive", code: "not_a_zip" });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ kind: "hub_reporting_file_refused" });
    expect(alerts[0].detail).toBe("A comp_report report email was refused at archive (not_a_zip). The Reporting tab keeps the previous figures until a good file arrives.");
  });

  it("a report email from the right sender with no file is set aside and told", async () => {
    const { deps, alerts } = withAlerts(harness(null));
    expect(await body(await handleInboundEmail(signedRequest(eventFor()), deps))).toMatchObject({ status: "ignored", reason: "no_attachment" });
    expect(alerts.map((a) => a.kind)).toEqual(["hub_reporting_attachment_refused"]);
  });

  it("a database outage answers 503 for Resend's retry, and is told", async () => {
    const { deps, alerts } = withAlerts(harness(await compFile(), { ingestFails: true }));
    expect((await handleInboundEmail(signedRequest(eventFor()), deps)).status).toBe(503);
    expect(alerts.map((a) => a.kind)).toEqual(["hub_reporting_retry"]);
  });

  it("\"processed\" with an ingestion the database refused is told, by parser and status", async () => {
    const { deps, alerts } = withAlerts(harness(await compFile()), { status: "rejected", rows_written: 0, unmapped: 0 });
    expect(await body(await handleInboundEmail(signedRequest(eventFor()), deps))).toMatchObject({ status: "processed" });
    expect(alerts.map((a) => a.kind)).toEqual(["hub_reporting_ingest_refused"]);
    expect(alerts[0].detail).toMatch(/^A comp_report report was read but the database did not save it: .*rejected/);
  });

  it("rows that matched no salon are told with their count", async () => {
    const { deps, alerts } = withAlerts(harness(await compFile()), { status: "ingested_with_rejections", rows_written: 3, unmapped: 2 });
    await handleInboundEmail(signedRequest(eventFor()), deps);
    expect(alerts.map((a) => a.kind)).toEqual(["hub_reporting_rows_unmapped"]);
    expect(alerts[0].detail).toMatch(/but \d+ row\(s\) matched no salon/);
  });

  it("an alert that throws never changes the answer", async () => {
    const h = harness({ bytes: new TextEncoder().encode("%PDF-1.7"), filename: "Comp Report.xlsx", contentType: XLSX });
    const deps: InboundDeps = { ...h.deps, alert: async () => { throw new Error("down"); } };
    expect(await body(await handleInboundEmail(signedRequest(eventFor()), deps))).toMatchObject({ status: "failed", stage: "archive" });
  });
});
