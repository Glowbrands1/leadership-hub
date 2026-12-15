// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BcsSaveInput, BcsStoreResult } from "@/lib/bcs/intake";
import { bcsTestWorkbook } from "@/lib/bcs/test-workbook";

/**
 * POST/GET /api/reporting/bcs-intake through the real route, with the database call replaced by an in-memory store that
 * answers like public.bcs_figures_import_machine (same SHA-256 twice: "duplicate"). Synthetic workbooks only.
 */
const saved = new Map<string, BcsSaveInput>();
const store = vi.fn(async (input: BcsSaveInput): Promise<BcsStoreResult> => {
  if (saved.has(input.sha256)) return { ok: true, status: "duplicate" };
  saved.set(input.sha256, input);
  return { ok: true, status: "imported" };
});
vi.mock("@/lib/bcs/intake-store.server", () => ({
  bcsIntakeStoreReady: (env: Record<string, string | undefined> = process.env) => !!env.LEADERSHIP_HUB_SUPABASE_URL && !!env.LEADERSHIP_HUB_SUPABASE_SECRET_KEY,
  storeBcsIntake: (input: BcsSaveInput) => store(input),
}));

const { GET, POST } = await import("./route");
const { resetBcsIntakeLimiter, MAX_FAILED_KEYS } = await import("@/lib/bcs/intake");

const KEY = "k".repeat(16) + "-synthetic-test-key-0123456789";
const URL = "https://hub.example.test/api/reporting/bcs-intake";

function configure() {
  vi.stubEnv("BCS_INTAKE_SECRET", KEY);
  vi.stubEnv("LEADERSHIP_HUB_SUPABASE_URL", "https://db.example.test");
  vi.stubEnv("LEADERSHIP_HUB_SUPABASE_SECRET_KEY", "service-role-placeholder");
}

function raw(bytes: Uint8Array, opts: { key?: string | null; name?: string | null; ip?: string } = {}) {
  const headers: Record<string, string> = { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "x-forwarded-for": opts.ip ?? "203.0.113.7" };
  if (opts.key !== null) headers.authorization = `Bearer ${opts.key ?? KEY}`;
  if (opts.name !== null) headers["x-file-name"] = opts.name ?? "BCS_Finished_Report_2026-12-12.xlsx";
  return new Request(URL, { method: "POST", headers, body: bytes as BodyInit });
}

function multipart(bytes: Uint8Array, name = "BCS_Finished_Report_2026-12-12.xlsx") {
  const form = new FormData();
  form.append("file", new File([bytes as BlobPart], name));
  return new Request(URL, { method: "POST", headers: { authorization: `Bearer ${KEY}`, "x-forwarded-for": "203.0.113.8" }, body: form });
}

beforeEach(() => {
  saved.clear();
  store.mockClear();
  resetBcsIntakeLimiter();
});
afterEach(() => vi.unstubAllEnvs());

describe("POST /api/reporting/bcs-intake: refused before anything is read or saved", () => {
  it("answers 404 when BCS_INTAKE_SECRET is unset, too short, or the database settings are missing (fail closed)", async () => {
    const wb = await bcsTestWorkbook();
    for (const setup of [
      () => vi.stubEnv("BCS_INTAKE_SECRET", ""),
      () => vi.stubEnv("BCS_INTAKE_SECRET", "short-key-under-32-characters"),
      () => vi.stubEnv("LEADERSHIP_HUB_SUPABASE_SECRET_KEY", ""),
      () => vi.stubEnv("LEADERSHIP_HUB_SUPABASE_URL", ""),
    ]) {
      configure();
      setup();
      const res = await POST(raw(wb));
      expect(res.status).toBe(404);
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
    expect(store).not.toHaveBeenCalled();
  });

  it("answers 401 with no key or a wrong key, and never echoes the key", async () => {
    configure();
    const wb = await bcsTestWorkbook();
    const none = await POST(raw(wb, { key: null }));
    expect(none.status).toBe(401);
    const wrongKey = KEY.slice(0, -1) + "X";
    const wrong = await POST(raw(wb, { key: wrongKey }));
    expect(wrong.status).toBe(401);
    const text = await wrong.text();
    expect(text).not.toContain(wrongKey);
    expect(text).not.toContain(KEY);
    expect(store).not.toHaveBeenCalled();
  });

  it(`refuses a caller outright (429) after ${MAX_FAILED_KEYS} wrong keys, even with the right key; other callers are unaffected`, async () => {
    configure();
    const wb = await bcsTestWorkbook();
    for (let i = 0; i < MAX_FAILED_KEYS; i++) expect((await POST(raw(wb, { key: `wrong-${i}`, ip: "198.51.100.1" }))).status).toBe(401);
    const blocked = await POST(raw(wb, { ip: "198.51.100.1" }));
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await POST(raw(wb, { ip: "198.51.100.2" }))).status).toBe(200);
  });

  it("answers 413 for a file over 3 MB, raw or multipart, before reading it as a workbook", async () => {
    configure();
    const big = new Uint8Array(3 * 1024 * 1024 + 1);
    const a = await POST(raw(big));
    expect(a.status).toBe(413);
    expect(await a.json()).toEqual({ ok: false, error: expect.stringContaining("3 MB") });
    expect((await POST(multipart(big))).status).toBe(413);
    expect(store).not.toHaveBeenCalled();
  });

  it("answers 422 for a file that is not .xlsx, with the import's own message", async () => {
    configure();
    const res = await POST(raw(new TextEncoder().encode("a,b\n1,2"), { name: "BCS_Finished_Report_2026-12-12.csv" }));
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ ok: false, error: "Only .xlsx workbooks can be imported (the BCS Daily Summary or BCS Consolidated)." });
    const fake = await POST(raw(new TextEncoder().encode("not a zip")));
    expect(fake.status).toBe(422);
    expect(await fake.json()).toEqual({ ok: false, error: "The file could not be read as an Excel workbook." });
    expect(store).not.toHaveBeenCalled();
  });

  it("answers 422 for a workbook the BCS parser does not recognise, with the parser's own message", async () => {
    configure();
    const res = await POST(raw(await bcsTestWorkbook({ summaries: false })));
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ ok: false, error: expect.stringContaining("No BCS Daily Summary") });
    expect(store).not.toHaveBeenCalled();
  });

  it("answers 400 for a raw body with no X-File-Name", async () => {
    configure();
    expect((await POST(raw(await bcsTestWorkbook(), { name: null }))).status).toBe(400);
  });
});

describe("POST /api/reporting/bcs-intake: a good workbook", () => {
  it("imports a nightly-report-shaped workbook (raw body), keeps only the seven stores, and answers without a figure", async () => {
    configure();
    const wb = await bcsTestWorkbook({ prefix: "DailySummary ", extraStore: true });
    const res = await POST(raw(wb));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(body).toEqual({ ok: true, status: "imported", asOf: "2026-12-12", sheets: ["DailySummary Daily", "DailySummary PTD", "DailySummary YTD"], stores: 7, skipped: ["NE Elsewhere"] });
    expect(JSON.stringify(body)).not.toMatch(/facts|current_value|prior_value/);

    expect(store).toHaveBeenCalledTimes(1);
    const input = store.mock.calls[0][0];
    expect(input.fileName).toBe("BCS_Finished_Report_2026-12-12.xlsx");
    expect(input.sha256).toBe(createHash("sha256").update(wb).digest("hex"));
    expect(new Set(input.parsed.facts.map((f) => f.store_number))).toEqual(new Set(["0066", "0067", "0219", "0225", "0236", "0264", "0309"]));
  });

  it("takes multipart/form-data (field \"file\") the same way", async () => {
    configure();
    const res = await POST(multipart(await bcsTestWorkbook({ prefix: "DailySummary " })));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, status: "imported", asOf: "2026-12-12", stores: 7 });
  });

  it("is safe to send again: the same file answers \"duplicate\" and saves nothing new", async () => {
    configure();
    const wb = await bcsTestWorkbook({ prefix: "DailySummary " });
    expect(await (await POST(raw(wb))).json()).toMatchObject({ status: "imported" });
    const again = await POST(multipart(wb, "renamed.xlsx"));
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ ok: true, status: "duplicate", asOf: "2026-12-12" });
    expect(saved.size).toBe(1);
  });

  it("answers 422 with the database's message when it refuses the figures, and 500 when it fails", async () => {
    configure();
    const wb = await bcsTestWorkbook();
    store.mockResolvedValueOnce({ ok: false, refused: "Unknown measure made_up" });
    const refused = await POST(raw(wb));
    expect(refused.status).toBe(422);
    expect(await refused.json()).toEqual({ ok: false, error: "The report was refused: Unknown measure made_up" });
    store.mockResolvedValueOnce({ ok: false });
    expect((await POST(raw(wb))).status).toBe(500);
    store.mockRejectedValueOnce(new Error("network"));
    const failed = await POST(raw(wb));
    expect(failed.status).toBe(500);
    expect(await failed.json()).toEqual({ ok: false, error: expect.stringContaining("could not be saved") });
  });
});

describe("GET /api/reporting/bcs-intake", () => {
  const get = (key: string | null) => new Request(URL, { headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), "x-forwarded-for": "203.0.113.9" } });

  it("says whether the secret and the database settings are set (true/false only), behind the same key", async () => {
    configure();
    const res = await GET(get(KEY));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ ok: true, secretSet: true, databaseSet: true });
    vi.stubEnv("LEADERSHIP_HUB_SUPABASE_SECRET_KEY", "");
    expect(await (await GET(get(KEY))).json()).toEqual({ ok: true, secretSet: true, databaseSet: false });
  });

  it("answers 401 without the key and 404 with the secret unset", async () => {
    configure();
    expect((await GET(get(null))).status).toBe(401);
    expect((await GET(get("wrong"))).status).toBe(401);
    vi.stubEnv("BCS_INTAKE_SECRET", "");
    expect((await GET(get(KEY))).status).toBe(404);
  });
});

describe("the service key reaches one database function only", () => {
  it("intake-store.server.ts calls public.bcs_figures_import_machine and nothing else (no table, no Storage)", () => {
    const src = readFileSync(join(process.cwd(), "src/lib/bcs/intake-store.server.ts"), "utf8");
    expect(src.match(/\.rpc\((\w+)/g)).toEqual([".rpc(BCS_MACHINE_IMPORT_FUNCTION"]);
    expect(src).toContain('BCS_MACHINE_IMPORT_FUNCTION = "bcs_figures_import_machine"');
    expect(src).not.toMatch(/\.from\(|\.storage\b/);
  });
});
