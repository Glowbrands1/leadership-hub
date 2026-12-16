import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { makeBubblesReportsTool } from "./bubbles-reports-tool";
import { loadBubblesStorePerformance } from "../partner/app-reports.server";
import { HUB_REVIEWS_HEADERS, signHubReviewsRequest } from "../partner/app-reviews-signature";
import { toolLabel } from "./citations";
import { buildSystemPrompt } from "./system";

/*
 * The owner, 16 Dec 2026: "bubble ai meeting etc all bubble ai and leadership hub ai to be able to read bubble reporting
 * all of it". The Hub's assistant reads Ask Bubbles' Store Performance through Ask Bubbles' signed read.
 */
const SECRET = "hub-reviews-secret-0123456789abcdef0123";
const run = (tool: ReturnType<typeof makeBubblesReportsTool>, input: Record<string, unknown>) =>
  (tool.execute as unknown as (a: Record<string, unknown>, o: unknown) => Promise<{ source: string; data: Record<string, unknown> }>)(input, { toolCallId: "t", messages: [] });

afterEach(() => {
  delete process.env.HUB_REVIEWS_SECRET_ASK_BUBBLES;
});

describe("the Hub assistant reads Ask Bubbles' Store Performance", () => {
  it("passes the tab, window and store through and returns Ask Bubbles' figures", async () => {
    const calls: unknown[] = [];
    const tool = makeBubblesReportsTool(async (input) => {
      calls.push(input);
      return { ok: true, result: { stores: [{ store: "Bellevue", net_sales: "$12,345" }] } };
    });
    const out = await run(tool, { tab: "labor", window: "wtd", store: "Bellevue" });
    expect(calls[0]).toEqual({ tab: "labor", window: "wtd", store: "Bellevue" });
    expect(out.source).toBe("Ask Bubbles · Store Performance");
    expect(JSON.stringify(out.data)).toContain("$12,345");
  });

  it("says why when it cannot read, and gives no figure", async () => {
    const out = await run(makeBubblesReportsTool(async () => ({ ok: false, reason: "not connected" })), {});
    expect(out.data).toEqual({ error: "not connected" });
  });

  it("the loader signs a store-performance request to /api/partner/hub-reports", async () => {
    process.env.HUB_REVIEWS_SECRET_ASK_BUBBLES = SECRET;
    let seen: { url: string; headers: Record<string, string>; body: string } | null = null;
    const fetchImpl = (async (url: URL, init: RequestInit) => {
      seen = { url: String(url), headers: init.headers as Record<string, string>, body: String(init.body) };
      return new Response(JSON.stringify({ app: "Ask Bubbles", result: { window: "Period to date" } }), { status: 200 });
    }) as unknown as typeof fetch;
    const res = await loadBubblesStorePerformance({ tab: "sales" }, { mayRead: async () => true, fetchImpl });
    expect(res).toEqual({ ok: true, result: { window: "Period to date" } });
    expect(seen!.url).toMatch(/\/api\/partner\/hub-reports$/);
    expect(JSON.parse(seen!.body)).toMatchObject({ report: "store-performance", tab: "sales" });
    const h = seen!.headers;
    expect(h[HUB_REVIEWS_HEADERS.signature]).toBe(signHubReviewsRequest(SECRET, "leadership-hub", h[HUB_REVIEWS_HEADERS.timestamp]!, seen!.body));
  });

  it("asks nothing of Ask Bubbles for someone who is not a Hub admin (the owner: admin only for financials)", async () => {
    process.env.HUB_REVIEWS_SECRET_ASK_BUBBLES = SECRET;
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const res = await loadBubblesStorePerformance({}, { mayRead: async () => false, fetchImpl });
    expect(res.ok).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("fails closed without the secret, and on Ask Bubbles' 404", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 404 })) as unknown as typeof fetch;
    expect(await loadBubblesStorePerformance({}, { mayRead: async () => true, fetchImpl })).toMatchObject({ ok: false, reason: expect.stringMatching(/not connected/) });
    process.env.HUB_REVIEWS_SECRET_ASK_BUBBLES = SECRET;
    expect(await loadBubblesStorePerformance({}, { mayRead: async () => true, fetchImpl })).toMatchObject({ ok: false, reason: expect.stringMatching(/not connected/) });
  });

  it("the prompt names the tool and no longer says there is no labor data at all", () => {
    const prompt = buildSystemPrompt({ pathname: "/", location: null, date: "2026-12-16", minutes: 600 } as never);
    expect(prompt).toContain("getBubblesStorePerformance");
    expect(prompt).not.toMatch(/no budget, P&L, COGS, labor or EBITDA/);
    expect(toolLabel("getBubblesStorePerformance", {}, true)).toBe("Looked at Ask Bubbles' Store Performance");
  });
});
