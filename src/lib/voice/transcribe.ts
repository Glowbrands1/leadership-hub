import "server-only";

import { z } from "zod";
import { PROVIDER_TIMEOUT_MS, RETRY_MAX_WAIT_MS, RETRY_MIN_REMAINING_MS, ROUTE_MAX_SECONDS } from "./voice-limits";

/**
 * Speech to text with AssemblyAI Sync (POST https://sync.assemblyai.com/v1/transcribe, model universal-3-6-pro), with
 * plain fetch. The only place in the app that talks to the speech provider. The audio and the text are never logged
 * or stored here; the caller gets the provider's text exactly as it came back.
 */
export const SYNC_URL = "https://sync.assemblyai.com/v1/transcribe";
export const SYNC_MODEL = "universal-3-6-pro";

export type AudioMime = "audio/webm" | "audio/mp4" | "audio/ogg" | "audio/wav";

export interface TranscribeInput {
  audio: Uint8Array;
  mime: AudioMime;
  keyterms: readonly string[];
  prompt: string;
}

export interface TranscribeDeps {
  fetch: typeof fetch;
  apiKey: string;
  /** When the route started (ms since epoch), so a retry is only tried when there is time left. */
  startedAt?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}

export interface TranscribeResult {
  text: string;
  audioSeconds: number | null;
  /** The provider's HTTP status as a number; 0 when no answer came back (timeout or network failure). */
  status: number;
  /** The provider's problem title, snake-cased ("audio_too_large"); "timeout" or "network" when no answer came back; null on success. */
  errorClass: string | null;
  retried: boolean;
}

const SuccessBody = z.object({
  text: z.string(),
  audio_duration_ms: z.number().nonnegative().nullish(),
});

const ProblemBody = z.object({ title: z.string().max(200) }).loose();

const RETRYABLE = new Set([429, 500, 503, 504]);

export function snakeCase(title: string): string {
  return (
    title
      .trim()
      .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 60) || "unknown"
  );
}

/** Seconds from a Retry-After header (delta seconds only), else null. */
function retryAfterMs(response: Response): number | null {
  const v = response.headers.get("retry-after");
  if (!v || !/^\d+(\.\d+)?$/.test(v.trim())) return null;
  return Math.round(Number(v) * 1000);
}

function body(input: TranscribeInput): FormData {
  const form = new FormData();
  // A copy into a plain ArrayBuffer: Blob wants ArrayBuffer-backed bytes.
  const bytes = new Uint8Array(input.audio.byteLength);
  bytes.set(input.audio);
  form.append("audio", new Blob([bytes], { type: input.mime }), input.mime === "audio/mp4" ? "clip.m4a" : `clip.${input.mime.slice(6)}`);
  const config = { keyterms_prompt: [...input.keyterms], prompt: input.prompt, language_codes: ["en"] };
  form.append("config", new Blob([JSON.stringify(config)], { type: "application/json" }));
  return form;
}

async function once(input: TranscribeInput, deps: TranscribeDeps): Promise<{ result: TranscribeResult; retryWaitMs: number | null }> {
  let response: Response;
  try {
    response = await deps.fetch(SYNC_URL, {
      method: "POST",
      headers: { Authorization: deps.apiKey, "X-AAI-Model": SYNC_MODEL },
      body: body(input),
      signal: AbortSignal.timeout(deps.timeoutMs ?? PROVIDER_TIMEOUT_MS),
    });
  } catch (e) {
    const name = typeof (e as { name?: unknown })?.name === "string" ? (e as { name: string }).name : "";
    const timeout = name === "TimeoutError" || name === "AbortError";
    return { result: { text: "", audioSeconds: null, status: 0, errorClass: timeout ? "timeout" : "network", retried: false }, retryWaitMs: null };
  }
  const status = Number(response.status);
  let json: unknown = null;
  try {
    json = await response.json();
  } catch {
    json = null;
  }
  if (response.ok) {
    const parsed = SuccessBody.safeParse(json);
    if (!parsed.success) return { result: { text: "", audioSeconds: null, status, errorClass: "invalid_response", retried: false }, retryWaitMs: null };
    const ms = parsed.data.audio_duration_ms;
    return { result: { text: parsed.data.text, audioSeconds: typeof ms === "number" ? ms / 1000 : null, status, errorClass: null, retried: false }, retryWaitMs: null };
  }
  const problem = ProblemBody.safeParse(json);
  const errorClass = problem.success ? snakeCase(problem.data.title) : `http_${status}`;
  return { result: { text: "", audioSeconds: null, status, errorClass, retried: false }, retryWaitMs: RETRYABLE.has(status) ? (retryAfterMs(response) ?? 1000) : null };
}

/**
 * One call, and one retry for 429, 500, 503 or 504 only when the wait is at most RETRY_MAX_WAIT_MS and at least
 * RETRY_MIN_REMAINING_MS of the route's time would be left. 400, 401, 413 and 415 are never retried.
 */
export async function transcribeVoice(input: TranscribeInput, deps: TranscribeDeps): Promise<TranscribeResult> {
  const now = deps.now ?? Date.now;
  const startedAt = deps.startedAt ?? now();
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const first = await once(input, deps);
  if (first.retryWaitMs === null || first.retryWaitMs > RETRY_MAX_WAIT_MS) return first.result;
  const remaining = ROUTE_MAX_SECONDS * 1000 - (now() - startedAt) - first.retryWaitMs;
  if (remaining < RETRY_MIN_REMAINING_MS) return first.result;
  await sleep(first.retryWaitMs);
  // The second try gets only the time that is left, so the route never runs past its limit.
  const timeoutMs = Math.min(deps.timeoutMs ?? PROVIDER_TIMEOUT_MS, remaining - 2_000);
  const second = await once(input, { ...deps, timeoutMs });
  return { ...second.result, retried: true };
}
