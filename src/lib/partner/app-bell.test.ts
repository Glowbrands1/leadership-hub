import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { HUB_BELL_HEADERS, HUB_BELL_SHARED_VECTOR, signHubBellRequest, verifyHubBellRequest } from "./app-bell-signature";
import { askAppBell } from "./app-bell.server";

/** The Hub asks Ask Sunny / Ask Bubbles for the signed-in person's bell (Pau, 11 Dec 2026). Invented names. */
const SECRET = "hub-bell-secret-0123456789abcdef0123456789";

afterEach(() => {
  delete process.env.HUB_BELL_SECRET_ASK_SUNNY;
  delete process.env.NEXT_PUBLIC_ASK_SUNNY_URL;
});

describe("the Hub's signed request for an app's bell", () => {
  it("signs the vector all three repositories check", () => {
    expect(signHubBellRequest(HUB_BELL_SHARED_VECTOR.secret, HUB_BELL_SHARED_VECTOR.caller, HUB_BELL_SHARED_VECTOR.timestamp, HUB_BELL_SHARED_VECTOR.body)).toBe(
      "b6304b7862fa4845e71bca4f847406754099d806a5d55b3335a63b66f5e3010f",
    );
  });

  it("sends only the person's email and the action, signed, to the app's hub-bell route", async () => {
    process.env.HUB_BELL_SECRET_ASK_SUNNY = SECRET;
    process.env.NEXT_PUBLIC_ASK_SUNNY_URL = "https://ask-sunny.test";
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const headers = init!.headers as Record<string, string>;
      const ok = verifyHubBellRequest({
        secret: SECRET,
        caller: headers[HUB_BELL_HEADERS.caller],
        timestamp: headers[HUB_BELL_HEADERS.timestamp],
        signature: headers[HUB_BELL_HEADERS.signature],
        body: String(init!.body),
        now: Date.now(),
      });
      expect(ok).toBe(true);
      expect(String(url)).toBe("https://ask-sunny.test/api/partner/hub-bell");
      expect(JSON.parse(String(init!.body))).toMatchObject({ email: "wren.halloway@example.com", action: "read", ids: ["11111111-1111-4111-8111-111111111111"] });
      return Response.json({ app: "Ask Sunny", account: true, unread: 0, items: [] });
    });
    const bell = await askAppBell("sunny", "Wren.Halloway@Example.com", { action: "read", ids: ["11111111-1111-4111-8111-111111111111"] }, fetchImpl as unknown as typeof fetch);
    expect(bell).toMatchObject({ source: "sunny", app: "Ask Sunny", baseUrl: "https://ask-sunny.test", items: [], unread: 0 });
  });

  it("asks nothing without the app's secret, and gives nothing when the app fails", async () => {
    const fetchImpl = vi.fn();
    expect(await askAppBell("sunny", "wren.halloway@example.com", { action: "list" }, fetchImpl as unknown as typeof fetch)).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
    process.env.HUB_BELL_SECRET_ASK_SUNNY = SECRET;
    expect(await askAppBell("sunny", "wren.halloway@example.com", { action: "list" }, (async () => new Response("no", { status: 503 })) as unknown as typeof fetch)).toBeNull();
    expect(await askAppBell("sunny", "wren.halloway@example.com", { action: "list" }, (async () => { throw new Error("down"); }) as unknown as typeof fetch)).toBeNull();
  });
});
