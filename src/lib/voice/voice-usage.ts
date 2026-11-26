import "server-only";

import { z } from "zod";

/**
 * Voice usage counters, reached only through public.voice_usage_start / voice_usage_finish as the signed-in person
 * (supabase/migrations/20261214120000_voice_usage.sql). The database holds the caps and the lock; this only calls it.
 * No audio and no text go in. Any failure to count or to write the pending row is reported as "unavailable" so the
 * route refuses (fail closed).
 */
export interface RpcClient {
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
}

export type StartOutcome =
  | { ok: true; id: string }
  | { ok: false; reason: "minute" | "day" | "company"; retryAfterSeconds: number }
  | { ok: false; reason: "unavailable" };

const StartAnswer = z.union([
  z.object({ ok: z.literal(true), id: z.uuid() }).strict(),
  z.object({ ok: z.literal(false), reason: z.enum(["minute", "day", "company"]), retry_after_seconds: z.number().int().min(1).max(86_400) }).strict(),
]);

export async function startVoiceUsage(client: RpcClient, clipSeconds: number): Promise<StartOutcome> {
  try {
    const { data, error } = await client.rpc("voice_usage_start", { p_clip_seconds: clipSeconds });
    if (error) return { ok: false, reason: "unavailable" };
    const parsed = StartAnswer.safeParse(data);
    if (!parsed.success) return { ok: false, reason: "unavailable" };
    return parsed.data.ok ? { ok: true, id: parsed.data.id } : { ok: false, reason: parsed.data.reason, retryAfterSeconds: parsed.data.retry_after_seconds };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

export interface FinishInput {
  status: "succeeded" | "failed";
  audioSeconds: number | null;
  httpStatus: number;
  errorClass: string | null;
  latencyMs: number;
}

/** Never throws. Returns whether the row was finished; a pending row that is never finished still counts. */
export async function finishVoiceUsage(client: RpcClient, id: string, input: FinishInput): Promise<boolean> {
  try {
    const { data, error } = await client.rpc("voice_usage_finish", {
      p_id: id,
      p_status: input.status,
      p_audio_seconds: input.audioSeconds,
      p_http_status: Math.trunc(input.httpStatus),
      p_error_class: input.errorClass,
      p_latency_ms: Math.max(0, Math.round(input.latencyMs)),
    });
    return !error && data === true;
  } catch {
    return false;
  }
}
