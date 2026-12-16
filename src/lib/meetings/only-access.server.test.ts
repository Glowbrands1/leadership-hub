import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("@/lib/salon/supabase.server", async (original) => ({ ...(await original<object>()), supabaseConfig: () => ({ url: "x", key: "y" }), createRequestClient: async () => ({ rpc }) }));
import { loadOnlyAccess, setAttendeeRemoved } from "./data.server";

beforeEach(() => rpc.mockReset());

describe("only access to the Hub", () => {
  it("the database's refusal (L1001) reads as the message, even when the page was bypassed", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "L1001", message: "x" } });
    expect(await setAttendeeRemoved("bcs-gm", "Ada One", true)).toEqual({ ok: false, message: "You can't remove yourself from this meeting because it's your only access to the Hub. Ask a Hub admin." });
  });
  it("a failed read is null, so the page leaves the buttons out instead of guessing", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "PGRST202" } });
    expect(await loadOnlyAccess("bcs-gm")).toBeNull();
    rpc.mockResolvedValue({ data: ["Ada One"], error: null });
    expect(await loadOnlyAccess("bcs-gm")).toEqual(["Ada One"]);
  });
});
