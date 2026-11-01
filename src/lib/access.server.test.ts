import { beforeEach, describe, expect, it, vi } from "vitest";

const order: string[] = [];
let roles: unknown = ["meeting_stc_dm"];
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => void order.push("connection") }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/meetings/data.server", () => ({ fixtureMode: () => false }));
vi.mock("@/lib/salon/supabase.server", () => ({
  supabaseConfig: () => ({ url: "http://x", key: "k" }),
  createRequestClient: async () => {
    order.push("client");
    return { rpc: async () => ({ data: roles, error: null }) };
  },
}));

import { viewerIsManagerOnly } from "./access.server";

describe("viewerIsManagerOnly", () => {
  beforeEach(() => {
    order.length = 0;
    roles = ["meeting_stc_dm"];
  });
  it("waits for the request (connection) before the session is read, so the layout never reads the clock while prerendering", async () => {
    await viewerIsManagerOnly();
    expect(order).toEqual(["connection", "client"]);
  });
  it("is true only when every role is a meeting role", async () => {
    expect(await viewerIsManagerOnly()).toBe(true);
    roles = ["meeting_stc_dm", "hub_admin"];
    expect(await viewerIsManagerOnly()).toBe(false);
    roles = [];
    expect(await viewerIsManagerOnly()).toBe(false);
  });
});
