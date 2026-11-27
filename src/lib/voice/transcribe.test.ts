import { describe, expect, it, vi } from "vitest";
import { SYNC_MODEL, SYNC_URL, snakeCase, transcribeVoice, type TranscribeDeps } from "./transcribe";

const audio = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4]);
const input = { audio, mime: "audio/webm" as const, keyterms: ["Robin Example", "Sample L10"], prompt: "A manager asks a question." };

const ok = (text: string, ms: number | null = 4200) => new Response(JSON.stringify({ text, words: [], confidence: 0.9, audio_duration_ms: ms, session_id: "00000000-0000-4000-8000-000000000001" }), { status: 200, headers: { "content-type": "application/json" } });
const problem = (status: number, title: string, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ status, title, detail: "Synthetic." }), { status, headers: { "content-type": "application/problem+json", ...headers } });

function deps(...responses: (Response | Error)[]): TranscribeDeps & { fetch: ReturnType<typeof vi.fn>; sleep: ReturnType<typeof vi.fn> } {
  const fetch = vi.fn();
  for (const r of responses) {
    if (!(r instanceof Response)) fetch.mockRejectedValueOnce(r);
    else fetch.mockResolvedValueOnce(r);
  }
  const sleep = vi.fn(async () => {});
  return { fetch, apiKey: "test-key-not-real", startedAt: 1_000, now: () => 2_000, sleep } as never;
}

describe("transcribeVoice", () => {
  it("200: returns the provider's text exactly, the audio length in seconds and a numeric status", async () => {
    const d = deps(ok("  um, what's on the Sample L10 agenda?  "));
    const r = await transcribeVoice(input, d);
    expect(r).toEqual({ text: "  um, what's on the Sample L10 agenda?  ", audioSeconds: 4.2, status: 200, errorClass: null, retried: false });
    expect(typeof r.status).toBe("number");
    const [url, init] = d.fetch.mock.calls[0];
    expect(url).toBe(SYNC_URL);
    expect(SYNC_URL).toBe("https://sync.assemblyai.com/v1/transcribe");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ Authorization: "test-key-not-real", "X-AAI-Model": SYNC_MODEL });
    expect(SYNC_MODEL).toBe("universal-3-6-pro");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    const form = init.body as FormData;
    const part = form.get("audio") as File;
    expect(part.type).toBe("audio/webm");
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(audio);
    const config = JSON.parse(await (form.get("config") as Blob).text());
    expect(config).toEqual({ keyterms_prompt: ["Robin Example", "Sample L10"], prompt: "A manager asks a question.", language_codes: ["en"] });
    expect(config).not.toHaveProperty("conversation_context");
    expect([...form.keys()].sort()).toEqual(["audio", "config"]);
  });

  it("sends audio/mp4 for an MP4 recording", async () => {
    const d = deps(ok("hello"));
    await transcribeVoice({ ...input, mime: "audio/mp4" }, d);
    expect(((d.fetch.mock.calls[0][1].body as FormData).get("audio") as File).type).toBe("audio/mp4");
  });

  it("empty text comes back as empty (the route turns it into 'I did not hear anything')", async () => {
    const r = await transcribeVoice(input, deps(ok("", null)));
    expect(r).toMatchObject({ text: "", audioSeconds: null, status: 200, errorClass: null });
  });

  it.each([
    [400, "Bad Audio", "bad_audio"],
    [401, "Unauthorized", "unauthorized"],
    [413, "Audio Too Large", "audio_too_large"],
    [415, "Unsupported Media Type", "unsupported_media_type"],
  ])("%i is never retried and keeps the snake-cased title", async (status, title, errorClass) => {
    const d = deps(problem(status, title), ok("should not be used"));
    const r = await transcribeVoice(input, d);
    expect(r).toEqual({ text: "", audioSeconds: null, status, errorClass, retried: false });
    expect(typeof r.status).toBe("number");
    expect(d.fetch).toHaveBeenCalledTimes(1);
  });

  it("429 with Retry-After within 2 s: waits that long and retries once", async () => {
    const d = deps(problem(429, "Too Many Requests", { "retry-after": "1" }), ok("second try"));
    const r = await transcribeVoice(input, d);
    expect(d.sleep).toHaveBeenCalledWith(1000);
    expect(r).toMatchObject({ text: "second try", status: 200, retried: true });
  });

  it("429 with a Retry-After longer than 2 s is not retried", async () => {
    const d = deps(problem(429, "Too Many Requests", { "retry-after": "5" }), ok("unused"));
    const r = await transcribeVoice(input, d);
    expect(d.fetch).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ status: 429, errorClass: "too_many_requests", retried: false });
  });

  it("503 then success", async () => {
    const d = deps(problem(503, "Capacity Exceeded"), ok("after 503"));
    expect(await transcribeVoice(input, d)).toMatchObject({ text: "after 503", status: 200, retried: true });
    expect(d.fetch).toHaveBeenCalledTimes(2);
  });

  it("504 then success", async () => {
    const d = deps(problem(504, "Inference Timeout"), ok("after 504"));
    expect(await transcribeVoice(input, d)).toMatchObject({ text: "after 504", status: 200, retried: true });
  });

  it("two failures in a row: the second answer is returned, and there is no third call", async () => {
    const d = deps(problem(500, "Inference Error"), problem(503, "Service Unavailable"), ok("unused"));
    expect(await transcribeVoice(input, d)).toMatchObject({ status: 503, errorClass: "service_unavailable", retried: true });
    expect(d.fetch).toHaveBeenCalledTimes(2);
  });

  it("no retry when less than 8 s of the route's 45 s would be left", async () => {
    const d = deps(problem(503, "Capacity Exceeded"), ok("unused"));
    const r = await transcribeVoice(input, { ...d, startedAt: 0, now: () => 37_000 });
    expect(d.fetch).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ status: 503, retried: false });
  });

  it("timeout: status 0 and errorClass timeout, not retried", async () => {
    const err = new DOMException("The operation timed out.", "TimeoutError");
    const d = deps(err as unknown as Error, ok("unused"));
    const r = await transcribeVoice(input, d);
    expect(r).toEqual({ text: "", audioSeconds: null, status: 0, errorClass: "timeout", retried: false });
    expect(typeof r.status).toBe("number");
    expect(d.fetch).toHaveBeenCalledTimes(1);
  });

  it("uses a 28 s timeout signal", async () => {
    const spy = vi.spyOn(AbortSignal, "timeout");
    await transcribeVoice(input, deps(ok("x")));
    expect(spy).toHaveBeenCalledWith(28_000);
    spy.mockRestore();
  });

  it("a 200 that does not match the schema is refused", async () => {
    const d = deps(new Response(JSON.stringify({ transcript: "wrong shape" }), { status: 200 }));
    expect(await transcribeVoice(input, d)).toMatchObject({ text: "", status: 200, errorClass: "invalid_response" });
  });

  it("snake-cases provider titles", () => {
    expect(snakeCase("Audio Too Short")).toBe("audio_too_short");
    expect(snakeCase("InferenceTimeout")).toBe("inference_timeout");
    expect(snakeCase("  ")).toBe("unknown");
  });
});
