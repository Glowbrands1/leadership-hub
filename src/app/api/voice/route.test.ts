// @vitest-environment node
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_BYTES } from "@/lib/voice/voice-limits";
import { VOICE_MESSAGES } from "@/lib/voice/messages";

/* The voice route authorizes itself, counts usage before the vendor call, and returns the provider's text as it is.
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
const webm = (n = 4096) => {
  const b = new Uint8Array(n);
  b.set([0x1a, 0x45, 0xdf, 0xa3]);
  return b;
};
const mp4 = (n = 4096) => {
  const b = new Uint8Array(n);
  b.set([0, 0, 0, 0x20, ...[..."ftypM4A "].map((c) => c.charCodeAt(0))]);
  return b;
};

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

function post(opts: { bytes?: Uint8Array; type?: string; seconds?: string; location?: string; extra?: [string, string]; headers?: Record<string, string> } = {}) {
  const form = new FormData();
  form.append("audio", new Blob([(opts.bytes ?? webm()) as BlobPart], { type: opts.type ?? "audio/webm;codecs=opus" }), "clip");
  form.append("seconds", opts.seconds ?? "3.20");
  if (opts.location) form.append("location", opts.location);
  if (opts.extra) form.append(...opts.extra);
  return new Request("https://hub.example.test/api/voice", { method: "POST", body: form, headers: opts.headers ?? { origin: "https://hub.example.test", host: "hub.example.test" } });
}
const route = () => import("./route");

describe("POST /api/voice: who may use it", () => {
  it("switch off: 404 and nothing is called", async () => {
    vi.stubEnv("VOICE_INPUT_ENABLED", "");
    const res = await (await route()).POST(post());
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: VOICE_MESSAGES.notAvailable, code: "not_available" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(h.rpc).toEqual([]);
  });

  it("VOICE_INPUT_USERS unset: 404 (an empty list means nobody)", async () => {
    vi.stubEnv("VOICE_INPUT_USERS", "");
    const res = await (await route()).POST(post());
    expect(res.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("email not on the list: 404", async () => {
    h.user = { id: "00000000-0000-4000-8000-0000000000c2", email: "casey.sample@example.test" };
    const res = await (await route()).POST(post());
    expect(res.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(h.rpc.map((r) => r.fn)).not.toContain("voice_usage_start");
  });

  it("on the list with different letter case and spaces: succeeds", async () => {
    h.user = { id: "00000000-0000-4000-8000-0000000000c1", email: "Robin.Example@Example.Test" };
    const res = await (await route()).POST(post());
    expect(res.status).toBe(200);
  });

  it("no speech key: 404", async () => {
    vi.stubEnv("ASSEMBLYAI_API_KEY", "");
    expect((await (await route()).POST(post())).status).toBe(404);
  });

  it("not signed in: 401", async () => {
    h.user = null;
    const res = await (await route()).POST(post());
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe(VOICE_MESSAGES.notAvailable);
  });

  it("sign-in not configured (sample modes): refused", async () => {
    vi.stubEnv("SALON_DATA_SOURCE", "sample");
    const res = await (await route()).POST(post());
    expect(res.status).toBe(404);
    expect(h.created).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("no active role: refused", async () => {
    h.roles = [];
    const res = await (await route()).POST(post());
    expect(res.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("roles cannot be read: refused (fail closed)", async () => {
    h.rolesError = { code: "XX000" };
    const res = await (await route()).POST(post());
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe(VOICE_MESSAGES.notAvailable);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("cross-site: 403 before anything else", async () => {
    const res = await (await route()).POST(post({ headers: { origin: "https://elsewhere.example.test", host: "hub.example.test" } }));
    expect(res.status).toBe(403);
    expect(h.created).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("POST /api/voice: the recording", () => {
  it("wrong type: 415", async () => {
    const res = await (await route()).POST(post({ type: "video/quicktime" }));
    expect(res.status).toBe(415);
    expect((await res.json()).error).toBe(VOICE_MESSAGES.badAudio);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("wrong first bytes for the declared type: 415", async () => {
    const res = await (await route()).POST(post({ bytes: mp4(), type: "audio/webm" }));
    expect(res.status).toBe(415);
    const junk = new Uint8Array(4096).fill(7);
    expect((await (await route()).POST(post({ bytes: junk }))).status).toBe(415);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("MP4 with the right bytes is sent as audio/mp4", async () => {
    const res = await (await route()).POST(post({ bytes: mp4(), type: "audio/mp4" }));
    expect(res.status).toBe(200);
    expect(((fetchMock.mock.calls[0][1] as RequestInit).body as FormData).get("audio")).toHaveProperty("type", "audio/mp4");
  });

  it("larger than MAX_BYTES: 413 while streaming, without trusting Content-Length", async () => {
    let pulled = 0;
    const chunk = new Uint8Array(256 * 1024);
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        pulled += chunk.byteLength;
        if (pulled > MAX_BYTES * 3) c.close();
        else c.enqueue(chunk);
      },
    });
    const req = new Request("https://hub.example.test/api/voice", {
      method: "POST",
      body,
      // @ts-expect-error Node needs duplex for a streamed body
      duplex: "half",
      headers: { origin: "https://hub.example.test", host: "hub.example.test", "content-type": "multipart/form-data; boundary=x", "content-length": "10" },
    });
    const res = await (await route()).POST(req);
    expect(res.status).toBe(413);
    expect((await res.json()).error).toBe(VOICE_MESSAGES.tooLong);
    expect(pulled).toBeLessThan(MAX_BYTES * 2);
    expect(h.rpc.map((r) => r.fn)).not.toContain("voice_usage_start");
  });

  it("too short: 'I did not hear anything'", async () => {
    const res = await (await route()).POST(post({ bytes: webm(200) }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(VOICE_MESSAGES.nothingHeard);
  });

  it("an unexpected field is refused (strict)", async () => {
    const res = await (await route()).POST(post({ extra: ["keyterms", "Injected Name"] }));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("POST /api/voice: success and provider answers", () => {
  it("success: the pending row first, then the vendor, then finish; the text comes back as it is", async () => {
    const res = await (await route()).POST(post({ location: "omaha-west" }));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ text: TRANSCRIPT });
    expect(h.rpc.map((r) => r.fn)).toEqual(["hub_my_roles", "voice_usage_start", "voice_usage_finish"]);
    expect(h.rpc[1].args).toEqual({ p_clip_seconds: 3.2 });
    expect(h.rpc[2].args).toMatchObject({ p_id: "00000000-0000-4000-8000-0000000000aa", p_status: "succeeded", p_audio_seconds: 3.1, p_http_status: 200, p_error_class: null });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://sync.assemblyai.com/v1/transcribe");
    const config = JSON.parse(await (((init.body as FormData).get("config")) as Blob).text());
    // CHANGED ON PURPOSE (the owner, 27 Nov 2026: "i said Curt, it spelled it as Kurt"): the people's first names follow,
    // so a first name said alone is spelled right too. Salon Details is locked for this person here, so adds nothing.
    expect(config.keyterms_prompt).toEqual(["Robin Example", "Sample Team L10", "Omaha West", "Robin"]);
  });

  it("no Storage call and no service-role key read", async () => {
    const reads = new Set<string>();
    const real = process.env;
    process.env = new Proxy(real, { get: (t, k) => (typeof k === "string" && reads.add(k), Reflect.get(t, k)) });
    try {
      const res = await (await route()).POST(post());
      expect(res.status).toBe(200);
    } finally {
      process.env = real;
    }
    expect(reads.has("LEADERSHIP_HUB_SUPABASE_SECRET_KEY")).toBe(false);
    expect(h.storage).not.toHaveBeenCalled();
    expect(h.created).toEqual([{ url: "https://hub.example.test", key: "publishable-test" }]);
    for (const f of ["src/app/api/voice/route.ts", "src/lib/voice/transcribe.ts", "src/lib/voice/voice-usage.ts", "src/lib/voice/keyterms.ts", "src/lib/voice/voice-config.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src).not.toMatch(/SECRET_KEY|service\.server|\.storage\b|writeFile|@ai-sdk\/assemblyai|from "assemblyai"/);
    }
  });

  it("no log line contains the text, a name, an email or the spelling hints", async () => {
    await (await route()).POST(post({ location: "omaha-west" }));
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ status: 401, title: "Unauthorized" }), { status: 401 }));
    await (await route()).POST(post());
    const all = logs.join("\n");
    expect(logs.length).toBeGreaterThan(0);
    for (const secret of [TRANSCRIPT, "Robin Example", "Sample Team L10", "Omaha West", PILOT, "robin", "test-key-not-real"]) expect(all.toLowerCase()).not.toContain(secret.toLowerCase());
  });

  it("empty text: 'I did not hear anything' (never a blank)", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ text: "   ", audio_duration_ms: 900 }), { status: 200 }));
    const res = await (await route()).POST(post());
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: VOICE_MESSAGES.nothingHeard, code: "no_speech" });
  });

  it.each([
    [400, "Bad Audio", 400, VOICE_MESSAGES.badAudio],
    [400, "Audio Too Short", 400, VOICE_MESSAGES.nothingHeard],
    [413, "Audio Too Large", 413, VOICE_MESSAGES.tooLong],
    [415, "Unsupported Media Type", 415, VOICE_MESSAGES.badAudio],
    [401, "Unauthorized", 503, VOICE_MESSAGES.notAvailable],
  ])("provider %i %s: %i with its sentence, finished as failed", async (status, title, ours, message) => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ status, title }), { status }));
    const res = await (await route()).POST(post());
    expect(res.status).toBe(ours);
    expect((await res.json()).error).toBe(message);
    expect(h.rpc.at(-1)).toMatchObject({ fn: "voice_usage_finish", args: { p_status: "failed", p_http_status: status } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("provider busy twice: 'Voice is busy'", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ status: 503, title: "Capacity Exceeded" }), { status: 503 }));
    const res = await (await route()).POST(post());
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe(VOICE_MESSAGES.busy);
  });

  it("timeout: 504 with the timeout sentence", async () => {
    fetchMock.mockRejectedValue(new DOMException("timed out", "TimeoutError"));
    const res = await (await route()).POST(post());
    expect(res.status).toBe(504);
    expect((await res.json()).error).toBe(VOICE_MESSAGES.timeout);
  });
});

describe("POST /api/voice: usage caps", () => {
  it("per minute: 429 with Retry-After and 'Try again in N seconds.'", async () => {
    h.start = { ok: false, reason: "minute", retry_after_seconds: 17 };
    const res = await (await route()).POST(post());
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("17");
    expect(await res.json()).toEqual({ error: "Try again in 17 seconds.", code: "rate_minute", retryAfterSeconds: 17 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("person day: 429", async () => {
    h.start = { ok: false, reason: "day", retry_after_seconds: 3600 };
    const res = await (await route()).POST(post());
    expect(res.status).toBe(429);
    expect((await res.json()).error).toBe(VOICE_MESSAGES.personDay);
  });

  it("company day: 429", async () => {
    h.start = { ok: false, reason: "company", retry_after_seconds: 3600 };
    const res = await (await route()).POST(post());
    expect((await res.json()).error).toBe(VOICE_MESSAGES.companyDay);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("counts cannot be read: refused before the vendor (fail closed)", async () => {
    h.start = { unexpected: true };
    const res = await (await route()).POST(post());
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe(VOICE_MESSAGES.notAvailable);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("GET /api/voice", () => {
  it("on the list: enabled with the person's id as userKey, nothing else, no-store", async () => {
    const res = await (await route()).GET();
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ enabled: true, userKey: "00000000-0000-4000-8000-0000000000c1" });
  });

  it.each([
    ["switch off", () => vi.stubEnv("VOICE_INPUT_ENABLED", "off")],
    ["not on the list", () => (h.user = { id: "00000000-0000-4000-8000-0000000000c2", email: "casey.sample@example.test" })],
    ["list empty", () => vi.stubEnv("VOICE_INPUT_USERS", "")],
    ["not signed in", () => (h.user = null)],
    ["no role", () => (h.roles = [])],
    ["sign-in not configured", () => vi.stubEnv("SALON_DATA_SOURCE", "sample")],
  ])("%s: { enabled: false } only", async (_, setup) => {
    setup();
    const res = await (await route()).GET();
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ enabled: false });
    for (const leak of [PILOT, "someone.else", "test-key-not-real", "secret-test", "publishable-test"]) expect(text).not.toContain(leak);
  });

  it("enabled answer never carries the list, the key or the email", async () => {
    const text = await (await (await route()).GET()).text();
    for (const leak of [PILOT, "someone.else", "test-key-not-real", "secret-test", "publishable-test", "@"]) expect(text).not.toContain(leak);
  });
});

describe('"i said Curt, it spelled it as Kurt" (the owner, 27 Nov 2026)', () => {
  /*
   * Invented people of the report's shape: "Cade Holloway" is in this person's meetings, and the provider hears "Kade".
   * Both halves are pinned: the name is a hint, and a mishearing that still comes back is respelled before it reaches
   * the box. Salon Details' names count too, but only when that page is open to this person.
   */
  it("i said Cade, it spelled it as Kade: the box gets the meeting's spelling", async () => {
    h.people = [{ id: "00000000-0000-4000-8000-0000000000c1", name: "Cade Holloway" }];
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ text: "Hey can you add a to-do for Kade Holloway please", audio_duration_ms: 3100 }), { status: 200 }));
    const res = await (await route()).POST(post());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: "Hey can you add a to-do for Cade Holloway please" });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const config = JSON.parse(await (((init.body as FormData).get("config")) as Blob).text());
    expect(config.keyterms_prompt).toContain("Cade Holloway");
    expect(logs.join("\n")).not.toMatch(/Holloway|Cade|Kade/);
  });

  it("Salon Details' salons and stores are hints and spellings only when that page is open to this person", async () => {
    h.salons = { ok: true, data: { SALONS: { "NE-PRV": { name: "Prairie Vista" }, "BCS-RVB": { name: "Riverbend Commons" } } } };
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ text: "How is Prairy Vista doing", audio_duration_ms: 3100 }), { status: 200 }));
    const res = await (await route()).POST(post());
    expect(await res.json()).toEqual({ text: "How is Prairie Vista doing" });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const config = JSON.parse(await (((init.body as FormData).get("config")) as Blob).text());
    expect(config.keyterms_prompt).toEqual(expect.arrayContaining(["Prairie Vista", "Riverbend Commons"]));

    h.salons = { ok: false, reason: "locked" };
    fetchMock.mockClear();
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ text: "How is Prairy Vista doing", audio_duration_ms: 3100 }), { status: 200 }));
    const locked = await (await route()).POST(post());
    expect(await locked.json()).toEqual({ text: "How is Prairy Vista doing" });
  });
});
