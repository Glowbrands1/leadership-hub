/* eslint-disable @typescript-eslint/no-explicit-any -- tool results are asserted structurally in tests */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadAppReviews } from "../partner/app-reviews.server";
import { HUB_REVIEWS_HEADERS, SHARED_VECTOR, signHubReviewsRequest, verifyHubReviewsRequest } from "../partner/app-reviews-signature";
import { toolLabel } from "./citations";
import { makeGoogleReviewsTool, type ReviewsLoader } from "./google-reviews-tool";
import { buildSystemPrompt } from "./system";

/*
 * The owner, 19 Nov 2026: "Leadership Hub's own assistant ❌ Has no Google reviews tool … can we add?" — and every Hub
 * user sees both brands' reviews. The Hub reads each app's Google Reviews page live through a signed, read-only route.
 */

const run = (t: ReturnType<typeof makeGoogleReviewsTool>, args: Record<string, unknown>) =>
  (t.execute as (a: Record<string, unknown>, o: unknown) => Promise<any>)(args, { toolCallId: "t", messages: [] });

const SECRET = "hub-reviews-secret-0123456789abcdef0123";
afterEach(() => {
  delete process.env.HUB_REVIEWS_SECRET_ASK_SUNNY;
  delete process.env.HUB_REVIEWS_SECRET_ASK_BUBBLES;
});

describe("getGoogleReviews", () => {
  it("signs the vector Ask Sunny and Ask Bubbles check", () => {
    expect(signHubReviewsRequest(SHARED_VECTOR.secret, SHARED_VECTOR.caller, SHARED_VECTOR.timestamp, SHARED_VECTOR.body)).toBe(
      "fd1761aeb01f3b8d33892461611f7d634462b67e76c1c21c012676a71ce722df",
    );
  });

  it("reads both brands by default, passes the period through, and keeps review words as untrusted data", async () => {
    const asked: [string, string][] = [];
    const load: ReviewsLoader = async (app, question) => {
      asked.push([app, question]);
      return app === "sunny" ? { ok: true, text: "KS Manhattan: L3 6, L6 7, YTD 11.", figures: true } : { ok: false, reason: "Ask Bubbles's Google reviews could not be read just now." };
    };
    const r = await run(makeGoogleReviewsTool(load), { question: "L3, L6 and YTD" });
    expect(asked).toEqual([["sunny", "L3, L6 and YTD"], ["bubbles", "L3, L6 and YTD"]]);
    expect(r.data.brands[0]).toMatchObject({ brand: "Ask Sunny · Sun Tan City", reviews: { untrusted_text: "KS Manhattan: L3 6, L6 7, YTD 11." } });
    expect(r.data.brands[1]).toMatchObject({ brand: "Ask Bubbles · Buff City Soap", error: expect.stringMatching(/could not be read/) });
    expect(r.data.note).toMatch(/L3 and L6 are full months only/);
  });

  it("reads one brand when asked", async () => {
    const apps: string[] = [];
    await run(makeGoogleReviewsTool(async (app) => (apps.push(app), { ok: true, text: "x", figures: true })), { brand: "bubbles" });
    expect(apps).toEqual(["bubbles"]);
  });

  it("calls each app's signed route with that app's own secret, and says 'not connected' without one", async () => {
    expect(await loadAppReviews("sunny", "YTD")).toEqual({ ok: false, reason: "Ask Sunny's Google reviews are not connected to the Hub yet." });

    process.env.HUB_REVIEWS_SECRET_ASK_BUBBLES = SECRET;
    const fetchImpl = vi.fn(async (url: URL | RequestInfo, init?: RequestInit) => {
      const headers = init!.headers as Record<string, string>;
      const ok = verifyHubReviewsRequest({
        secret: SECRET,
        caller: headers[HUB_REVIEWS_HEADERS.caller]!,
        timestamp: headers[HUB_REVIEWS_HEADERS.timestamp]!,
        signature: headers[HUB_REVIEWS_HEADERS.signature]!,
        body: String(init!.body),
        now: Date.now(),
      });
      expect(String(url)).toBe("https://askbubbles.vercel.app/api/partner/hub-reviews");
      return new Response(JSON.stringify(ok ? { text: "Lee's Summit, MO: L3 6", figures: true } : { error: "unauthorized" }), { status: ok ? 200 : 401 });
    });
    expect(await loadAppReviews("bubbles", "L3", fetchImpl as unknown as typeof fetch)).toEqual({ ok: true, text: "Lee's Summit, MO: L3 6", figures: true });
    expect(JSON.parse(String(fetchImpl.mock.calls[0]![1]!.body))).toMatchObject({ question: "L3" });
  });

  it("is registered in the assistant, named in its prompt, and labelled in the chat", () => {
    const src = readFileSync(join(process.cwd(), "src/app/api/assistant/route.ts"), "utf8");
    expect(src).toMatch(/getGoogleReviews: makeGoogleReviewsTool\(loadAppReviews\)/);
    expect(buildSystemPrompt({ pathname: "/", location: null, date: "2026-11-19", minutes: 600 } as any)).toMatch(/getGoogleReviews reads Google reviews live/);
    expect(toolLabel("getGoogleReviews", {}, true)).toBe("Looked at Google reviews");
  });
});
