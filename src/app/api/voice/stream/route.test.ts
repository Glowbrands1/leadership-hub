// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* Stand-ins as in ../route.test.ts (the voice route): auth, roles, usage RPCs, meetings, Salon Details.
   Every name and address here is invented. */
const h = vi.hoisted(() => ({
  user: null as null | { id: string; email: string },
  roles: ["salon_viewer"] as unknown,
  rolesError: null as unknown,
  start: { ok: true, id: "00000000-0000-4000-8000-0000000000aa" } as unknown,
  rpc: [] as { fn: string; args?: Record<string, unknown> }[],
  storage: vi.fn(),
  created: [] as unknown[],
  people: [{ id: "00000000-0000-4000-8000-0000000000b1", name: "Robin Example" }] as { id: string; name: string }[],
  salons: { ok: false, reason: "locked" } as unknown,
}));

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/salon/supabase.server", () => ({
  supabaseConfig: (env: Record<string, string | undefined>) =>
    env.LEADERSHIP_HUB_SUPABASE_URL && env.LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY ? { url: env.LEADERSHIP_HUB_SUPABASE_URL, key: env.LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY } : null,
  createRequestClient: async (config: unknown) => {
    h.created.push(config);
    return {
      auth: { getUser: async () => ({ data: { user: h.user }, error: null }) },
      storage: { from: h.storage },
      rpc: async (fn: string, args?: Record<string, unknown>) => {
        h.rpc.push({ fn, args });
        if (fn === "hub_my_roles") return { data: h.roles, error: h.rolesError };
        if (fn === "voice_usage_start") return { data: h.start, error: null };
        if (fn === "voice_usage_finish") return { data: true, error: null };
        return { data: null, error: { code: "42883" } };
      },
    };
  },
}));
vi.mock("@/lib/meetings/data.server", () => ({
  listPeopleInMyMeetings: async () => h.people,
  listMyMeetings: async () => ({ ok: true, meetings: [{ key: "sample-l10", name: "Sample Team L10", team: "", cadence: "", description: "" }] }),
}));

// Salon Details, as the assistant's loader returns it to this person: locked unless a test opens it.
vi.mock("@/lib/assistant/app-loaders.server", () => ({ appLoaders: { loadSalons: async () => h.salons } }));

const PILOT = "robin.example@example.test";
const TRANSCRIPT = "What did Robin Example say in the Sample Team L10?";

let fetchMock: ReturnType<typeof vi.fn>;
let logs: string[];

beforeEach(() => {
  h.people = [{ id: "00000000-0000-4000-8000-0000000000b1", name: "Robin Example" }];
  h.salons = { ok: false, reason: "locked" };
  vi.stubEnv("VOICE_INPUT_ENABLED", "on");
  vi.stubEnv("VOICE_INPUT_USERS", ` someone.else@example.test , ${PILOT.toUpperCase()} `);
  vi.stubEnv("ASSEMBLYAI_API_KEY", "test-key-not-real");
  vi.stubEnv("SALON_DATA_SOURCE", "supabase");
  vi.stubEnv("LEADERSHIP_HUB_SUPABASE_URL", "https://hub.example.test");
  vi.stubEnv("LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY", "publishable-test");
  vi.stubEnv("LEADERSHIP_HUB_SUPABASE_SECRET_KEY", "secret-test-should-never-be-read");
  h.user = { id: "00000000-0000-4000-8000-0000000000c1", email: PILOT };
  h.roles = ["salon_viewer"];
  h.rolesError = null;
  h.start = { ok: true, id: "00000000-0000-4000-8000-0000000000aa" };
  h.rpc = [];
  h.created = [];
  h.storage.mockReset();
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ text: TRANSCRIPT, words: [], confidence: 0.9, audio_duration_ms: 3100, session_id: "s" }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  logs = [];
  for (const level of ["log", "info", "warn", "error", "debug"] as const) vi.spyOn(console, level).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(" ")));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});


/*
 * POST /api/voice/stream: live dictation (the owner, 27 Nov 2026: "it transcribes as you talk then when done, press check
 * mark and auto send"). The token endpoint is the fake fetch. Invented people only: "Cade Holloway" heard as "Kade".
 */
function post(body: Record<string, unknown>, headers: Record<string, string> = { origin: "https://hub.example.test", host: "hub.example.test" }) {
  return new Request("https://hub.example.test/api/voice/stream", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });
}
const route = () => import("./route");

async function started(): Promise<{ socketUrl: string; session: string }> {
  fetchMock.mockResolvedValueOnce(Response.json({ token: "tmp-token-not-real", expires_in_seconds: 60 }));
  const res = await (await route()).POST(post({ action: "start" }));
  expect(res.status).toBe(200);
  return (await res.json()) as { socketUrl: string; session: string };
}

describe("POST /api/voice/stream", () => {
  it("start: a usage row first, then a token; the socket URL carries the token and audio format, never a name or the key", async () => {
    const body = await started();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://token.assemblyai.com/v1/token");
    expect(JSON.parse(String(init.body))).toMatchObject({ product: "streaming", expires_in_seconds: 60, max_session_duration_seconds: 60 });
    expect(h.rpc.map((r) => r.fn)).toEqual(["hub_my_roles", "voice_usage_start"]);
    const socket = new URL(body.socketUrl);
    expect(socket.searchParams.get("token")).toBe("tmp-token-not-real");
    expect(socket.searchParams.has("keyterms_prompt")).toBe(false);
    expect(JSON.stringify(body)).not.toMatch(/Robin|test-key-not-real/);
  });

  it("not on the pilot list: 404 and no token", async () => {
    vi.stubEnv("VOICE_INPUT_USERS", "someone.else@example.test");
    const res = await (await route()).POST(post({ action: "start" }));
    expect(res.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("cross-site: 403", async () => {
    const res = await (await route()).POST(post({ action: "start" }, { origin: "https://elsewhere.example.test", host: "hub.example.test" }));
    expect(res.status).toBe(403);
  });

  it("the token cannot be minted: 'record instead', and the row is finished at 0 seconds", async () => {
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 500 }));
    const res = await (await route()).POST(post({ action: "start" }));
    expect(res.status).toBe(503);
    expect(((await res.json()) as { code: string }).code).toBe("stream_unavailable");
    expect(h.rpc.at(-1)).toMatchObject({ fn: "voice_usage_finish", args: { p_status: "failed", p_audio_seconds: 0 } });
  });

  it("✓ (i said Cade, it heard Kade): the meeting's spelling comes back, and no log line names them", async () => {
    h.people = [{ id: "00000000-0000-4000-8000-0000000000c2", name: "Cade Holloway" }];
    // The session is billed by the server's clock since "start" (see the daily-cap tests below), so 4.2 s pass here.
    const clock = vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
    const { session } = await started();
    clock.mockReturnValue(1_800_000_004_200);
    const res = await (await route()).POST(post({ action: "finish", session, outcome: "send", text: "Add a to-do for Kade Holloway", seconds: 4.2 }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ text: "Add a to-do for Cade Holloway" });
    expect(h.rpc.at(-1)).toMatchObject({ fn: "voice_usage_finish", args: { p_status: "succeeded", p_audio_seconds: 4.2 } });
    expect(logs.join("\n")).not.toMatch(/Holloway|Kade|Cade|tmp-token/);
  });

  it("✕: nothing comes back but ok", async () => {
    const { session } = await started();
    const res = await (await route()).POST(post({ action: "finish", session, outcome: "discard", text: "", seconds: 3 }));
    expect(await res.json()).toEqual({ ok: true });
  });

  it("only a handle signed for this person is accepted", async () => {
    const { session } = await started();
    h.user = { id: "00000000-0000-4000-8000-0000000000d9", email: PILOT };
    const res = await (await route()).POST(post({ action: "finish", session, outcome: "send", text: "Kade Holloway", seconds: 2 }));
    expect(res.status).toBe(404);
  });

  /*
   * The daily caps count billed seconds, and "finish" used to bill whatever the browser said: a client sending
   * `seconds: 0` after a full minute of dictation used no voice time at all. It is billed by the server's clock now.
   */
  describe("billing a session (the daily caps cannot be dodged by the browser's seconds)", () => {
    const T0 = 1_800_000_000_000;

    it("a client that reports 0 seconds after 45 s is billed 45 s", async () => {
      const clock = vi.spyOn(Date, "now").mockReturnValue(T0);
      const { session } = await started();
      clock.mockReturnValue(T0 + 45_000);
      const res = await (await route()).POST(post({ action: "finish", session, outcome: "discard", text: "", seconds: 0 }));
      expect(res.status).toBe(200);
      expect(h.rpc.at(-1)).toMatchObject({ fn: "voice_usage_finish", args: { p_status: "succeeded", p_audio_seconds: 45 } });
    });

    it("a client that reports more than the server measured is billed what the server measured", async () => {
      const clock = vi.spyOn(Date, "now").mockReturnValue(T0);
      const { session } = await started();
      clock.mockReturnValue(T0 + 3_500);
      await (await route()).POST(post({ action: "finish", session, outcome: "discard", text: "", seconds: 50 }));
      expect(h.rpc.at(-1)).toMatchObject({ fn: "voice_usage_finish", args: { p_audio_seconds: 3.5 } });
    });

    it("a session finished long after it started is billed the session maximum (60 s), not more", async () => {
      const clock = vi.spyOn(Date, "now").mockReturnValue(T0);
      const { session } = await started();
      clock.mockReturnValue(T0 + 600_000);
      await (await route()).POST(post({ action: "finish", session, outcome: "discard", text: "", seconds: 0 }));
      expect(h.rpc.at(-1)).toMatchObject({ fn: "voice_usage_finish", args: { p_audio_seconds: 60 } });
    });

    it("a handle signed before start times were recorded is billed the full session it reserved (60 s)", async () => {
      const { createHmac } = await import("node:crypto");
      const usage = "00000000-0000-4000-8000-0000000000aa";
      const legacy = `${usage}.${createHmac("sha256", "test-key-not-real").update(`voice-stream:${h.user!.id}:${usage}`).digest("base64url")}`;
      const res = await (await route()).POST(post({ action: "finish", session: legacy, outcome: "discard", text: "", seconds: 0 }));
      expect(res.status).toBe(200);
      expect(h.rpc.at(-1)).toMatchObject({ fn: "voice_usage_finish", args: { p_audio_seconds: 60 } });
    });

    it("the start time in the handle cannot be moved: an edited handle is refused and nothing is finished", async () => {
      const clock = vi.spyOn(Date, "now").mockReturnValue(T0);
      const { session } = await started();
      clock.mockReturnValue(T0 + 45_000);
      const [id, , sig] = session.split(".");
      const moved = [id, String(T0 + 44_000), sig].join(".");
      const before = h.rpc.length;
      const res = await (await route()).POST(post({ action: "finish", session: moved, outcome: "discard", text: "", seconds: 0 }));
      expect(res.status).toBe(404);
      expect(h.rpc.slice(before).map((r) => r.fn)).not.toContain("voice_usage_finish");
    });
  });
});
