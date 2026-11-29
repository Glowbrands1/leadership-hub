import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = { signOut: vi.fn() };
vi.mock("server-only", () => ({}));
vi.mock("@/lib/hub-auth", () => ({ hubAuthEnabled: () => true, sameSiteRequest: () => true }));
vi.mock("@/lib/salon/supabase.server", () => ({
  supabaseConfig: () => ({ url: "http://x", key: "k" }),
  createRequestClient: async () => ({ auth }),
}));

import { POST } from "./route";

beforeEach(() => {
  vi.clearAllMocks();
  auth.signOut.mockResolvedValue({ error: null });
});

describe("POST /logout", () => {
  /*
   * Reported 20 Nov 2026: "when switching between them in the same browser,
   * people get logged off and not save their credentials." Sign out asked
   * Supabase for its default "global" sign-out, which ends EVERY session the
   * person has, so their phone and other browsers were signed out too.
   */
  it("ends this browser's session only, never the person's other ones", async () => {
    const res = await POST(new Request("https://hub.example/logout", { method: "POST" }));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/login");
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });
});
