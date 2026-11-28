// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * The assistant route checks the caller itself, as the voice routes do (it does not rely on src/proxy.ts): a signed-in
 * Hub person with an active role. A deployment without Hub sign-in (sample, encrypted or private-file Salon Details)
 * answers "not available" and never reaches the model, so the API key cannot be spent by anyone who finds the URL.
 * Invented ids only.
 */
const h = vi.hoisted(() => ({
  user: null as null | { id: string; email: string },
  roles: ["salon_viewer"] as unknown,
  rolesError: null as unknown,
  model: 0,
}));

vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("@/lib/assistant/question-log.server", () => ({ saveQuestion: async () => {} }));
vi.mock("@/lib/assistant/app-loaders.server", () => ({ appLoaders: {} }));
vi.mock("@/lib/reporting/data.server", () => ({ loadReporting: async () => ({}) }));
vi.mock("@/lib/salon/supabase.server", () => ({
  supabaseConfig: (env: Record<string, string | undefined>) =>
    env.LEADERSHIP_HUB_SUPABASE_URL && env.LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY ? { url: env.LEADERSHIP_HUB_SUPABASE_URL, key: env.LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY } : null,
  createRequestClient: async () => ({
    auth: { getUser: async () => ({ data: { user: h.user }, error: null }) },
    rpc: async (fn: string) => (fn === "hub_my_roles" ? { data: h.roles, error: h.rolesError } : { data: null, error: { code: "42883" } }),
  }),
}));
vi.mock("ai", async (orig) => {
  const real = await orig<typeof import("ai")>();
  return {
    ...real,
    streamText: () => {
      h.model += 1;
      return { toUIMessageStreamResponse: () => new Response("ok") };
    },
  };
});

function signInOn() {
  vi.stubEnv("SALON_DATA_SOURCE", "supabase");
  vi.stubEnv("LEADERSHIP_HUB_SUPABASE_URL", "https://hub.example.test");
  vi.stubEnv("LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY", "publishable-test");
}

beforeEach(() => {
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key-not-real");
  vi.stubEnv("SALON_DATA_SOURCE", "");
  vi.stubEnv("LEADERSHIP_HUB_SUPABASE_URL", "");
  vi.stubEnv("LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY", "");
  h.user = null;
  h.roles = ["salon_viewer"];
  h.rolesError = null;
  h.model = 0;
});
afterEach(() => vi.unstubAllEnvs());

const post = () =>
  new Request("https://hub.example.test/api/assistant", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.1.0.${Math.floor(Math.random() * 250)}` },
    body: JSON.stringify({ messages: [{ id: "u", role: "user", parts: [{ type: "text", text: "What are this week's open to-dos?" }] }] }),
  });
const route = () => import("./route");

describe("the assistant route checks who is asking", () => {
  it("without Hub sign-in (sample data): not available, the model is never called, and GET says not configured", async () => {
    vi.stubEnv("SALON_DATA_SOURCE", "sample");
    const { POST, GET } = await route();
    const res = await POST(post());
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: "not_available" });
    expect(h.model).toBe(0);
    expect(await (await GET()).json()).toEqual({ configured: false });
  });

  it("signed out: 401 and no model call", async () => {
    signInOn();
    const res = await (await route()).POST(post());
    expect(res.status).toBe(401);
    expect(h.model).toBe(0);
  });

  it("signed in with no active role: 403 and no model call", async () => {
    signInOn();
    h.user = { id: "00000000-0000-4000-8000-0000000000e1", email: "casey.example@example.test" };
    h.roles = [];
    const res = await (await route()).POST(post());
    expect(res.status).toBe(403);
    expect(h.model).toBe(0);
  });

  it("roles cannot be read: 503 (fail closed) and no model call", async () => {
    signInOn();
    h.user = { id: "00000000-0000-4000-8000-0000000000e1", email: "casey.example@example.test" };
    h.rolesError = { code: "XX000" };
    const res = await (await route()).POST(post());
    expect(res.status).toBe(503);
    expect(h.model).toBe(0);
  });

  it("a signed-in person with an active role (a meetings-only manager too) is answered, and GET says configured", async () => {
    signInOn();
    h.user = { id: "00000000-0000-4000-8000-0000000000e1", email: "casey.example@example.test" };
    h.roles = ["meeting_stc_dm"];
    const { POST, GET } = await route();
    const res = await POST(post());
    expect(res.status).toBe(200);
    expect(h.model).toBe(1);
    expect(await (await GET()).json()).toEqual({ configured: true });
  });
});
