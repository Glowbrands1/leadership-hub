import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PARTNER_HEADERS, signPartnerRequest } from "@/lib/partner/signature";

import { HUB_ALERT_RESEND_MS, clearOpsAlertThrottle, notifyOps } from "./alerts";

/**
 * Owner, 29 Nov 2026: Hub alerts "will only alert developer … send to sunny alerts". notifyOps logs one ops.alert line
 * and posts the alert, signed as the Hub, to Ask Sunny's /api/partner/hub-ops-alert (which rings OPS_ALERT_EMAILS only).
 * It never throws. Invented hosts and secrets only.
 */
const SECRET = "hub-partner-secret-for-tests-0123456789";
const ENV = { ASK_SUNNY_URL: "https://sunny.example.test", HUB_PARTNER_SECRET_ASK_SUNNY: SECRET };
const NOW = Date.parse("2026-11-29T20:00:00Z");
const EVENT = { kind: "hub_reporting_file_refused", title: "a report email could not be read", detail: "A sales_totals report email was refused at parse (template_drift)." };

type Call = { url: string; headers: Record<string, string>; body: string };
let errors: ReturnType<typeof vi.spyOn>;

function fetcher(status = 200, calls: Call[] = []) {
  return {
    calls,
    fn: async (url: string, init: { headers: Record<string, string>; body: string }) => {
      calls.push({ url, headers: init.headers, body: init.body });
      return { status };
    },
  };
}
const lines = (): Record<string, unknown>[] => (errors.mock.calls as unknown[][]).map((args) => JSON.parse(String(args[0])) as Record<string, unknown>);

beforeEach(() => {
  clearOpsAlertThrottle();
  errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => errors.mockRestore());

describe("a Hub failure is told to the developer through Ask Sunny", () => {
  it("logs the alert and posts it to Ask Sunny, signed as leadership-hub", async () => {
    const f = fetcher();
    expect(await notifyOps(EVENT, { env: ENV, fetcher: f.fn, now: () => NOW, nonce: () => "nonce-0123456789abcdef" })).toBe("sent");
    expect(lines()[0]).toMatchObject({ event: "ops.alert", app: "leadership-hub", kind: "hub_reporting_file_refused" });
    const [call] = f.calls;
    expect(call.url).toBe("https://sunny.example.test/api/partner/hub-ops-alert");
    expect(call.headers[PARTNER_HEADERS.partner]).toBe("leadership-hub");
    expect(call.headers[PARTNER_HEADERS.signature]).toBe(signPartnerRequest(SECRET, "leadership-hub", String(NOW), call.body));
    expect(JSON.parse(call.body)).toEqual({ nonce: "nonce-0123456789abcdef", ...EVENT });
  });

  it("without Ask Sunny's URL or secret, it is a log line only", async () => {
    const f = fetcher();
    expect(await notifyOps(EVENT, { env: {}, fetcher: f.fn })).toBe("not_configured");
    expect(f.calls).toEqual([]);
    expect(lines().map((l) => l.event)).toEqual(["ops.alert", "ops.alert_not_sent"]);
  });

  it("a refusal or an unreachable Ask Sunny is logged, never thrown", async () => {
    expect(await notifyOps(EVENT, { env: ENV, fetcher: fetcher(404).fn })).toBe("refused");
    expect(await notifyOps(EVENT, { env: ENV, fetcher: async () => { throw new TypeError("fetch failed"); } })).toBe("unreachable");
    expect(lines().filter((l) => l.event === "ops.alert_not_sent").map((l) => l.reason)).toEqual(["refused", "unreachable"]);
  });

  it("the same alert is sent at most once an hour from one instance", async () => {
    const f = fetcher();
    await notifyOps(EVENT, { env: ENV, fetcher: f.fn, now: () => NOW });
    expect(await notifyOps(EVENT, { env: ENV, fetcher: f.fn, now: () => NOW + 60_000 })).toBe("recently_sent");
    expect(await notifyOps(EVENT, { env: ENV, fetcher: f.fn, now: () => NOW + HUB_ALERT_RESEND_MS })).toBe("sent");
    expect(f.calls).toHaveLength(2);
  });

  it("a kind that is not hub_ is sent as hub_unknown", async () => {
    const f = fetcher();
    await notifyOps({ ...EVENT, kind: "woven_directory_sync_failed" }, { env: ENV, fetcher: f.fn });
    expect(JSON.parse(f.calls[0].body).kind).toBe("hub_unknown");
  });
});
