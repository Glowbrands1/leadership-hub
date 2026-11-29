import { z } from "zod";
import { hubAuthEnabled, sameSiteRequest } from "@/lib/hub-auth";
import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";
import { buildVoiceHints } from "@/lib/voice/keyterms";
import { correctSpokenNames } from "@/lib/voice/spoken-names";
import { perMinuteMessage, VOICE_MESSAGES } from "@/lib/voice/messages";
import { billedSessionSeconds, mintStreamingToken, readSessionHandle, signSessionHandle, streamingSocketUrl, SESSION_MAX_SECONDS } from "@/lib/voice/streaming";
import { voiceInputEnabledFor, voiceSwitchOn } from "@/lib/voice/voice-config";
import { finishVoiceUsage, startVoiceUsage } from "@/lib/voice/voice-usage";

/**
 * Live dictation for the Leadership Assistant's chat box (the owner, 27 Nov 2026: "it transcribes as you talk then when
 * done, press check mark and auto send"; the same mechanism as Ask Sunny and Ask Bubbles). JSON, two steps, each
 * authorised like a recording on POST /api/voice: same site, a signed-in Hub person with an active role, on the
 * VOICE_INPUT_USERS pilot list, with VOICE_INPUT_ENABLED on.
 *
 *   "start"   starts a usage row for a full session (as the person, so the database's caps apply) and mints a
 *             short-lived AssemblyAI streaming token. Answers the socket URL (never the key, never any names) and a
 *             session handle signed for this person. Any failure answers an error the browser reads as "record instead".
 *   "finish"  the final text. The row is finished with the seconds the SERVER measured since "start" (signed into the
 *             handle, capped at the session maximum), never the browser's own count, so the daily caps hold. For ✓ ("send")
 *             the text is respelled against the people in the person's meetings and Salon Details' salons and stores
 *             (`spoken-names.ts`) and the corrected text answered; for ✕ ("discard") nothing but ok.
 *
 * Nothing here stores or logs audio, text, names, the token or the handle. Logs carry counts and codes only.
 */
export const maxDuration = 20;

const NO_STORE = { "Cache-Control": "no-store" };

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), location: z.string().regex(/^[a-z0-9-]{1,60}$/).optional() }).strict(),
  z
    .object({
      action: z.literal("finish"),
      location: z.string().regex(/^[a-z0-9-]{1,60}$/).optional(),
      session: z.string().min(10).max(200),
      outcome: z.enum(["send", "discard"]),
      text: z.string().max(5_000),
      seconds: z.number().min(0).max(10_000),
    })
    .strict(),
]);

function fail(code: string, error: string, status: number, retryAfterSeconds?: number) {
  const headers: Record<string, string> = { ...NO_STORE };
  if (retryAfterSeconds) headers["Retry-After"] = String(retryAfterSeconds);
  return Response.json({ error, code, ...(retryAfterSeconds ? { retryAfterSeconds } : {}) }, { status, headers });
}

function log(event: string, fields: Record<string, string | number | boolean | null>) {
  console.info(`[voice-stream] ${event}`, JSON.stringify(fields));
}

function apiKey(): string {
  return (process.env.ASSEMBLYAI_API_KEY ?? "").trim();
}

export async function POST(request: Request) {
  const started = Date.now();
  if (!sameSiteRequest(request.headers)) return fail("cross_site", VOICE_MESSAGES.notAvailable, 403);
  if (!voiceSwitchOn(process.env)) return fail("not_available", VOICE_MESSAGES.notAvailable, 404);
  const config = supabaseConfig(process.env);
  if (!hubAuthEnabled(process.env) || !config) return fail("not_available", VOICE_MESSAGES.notAvailable, 404);

  let client: Awaited<ReturnType<typeof createRequestClient>>;
  let userId: string;
  try {
    client = await createRequestClient(config);
    const {
      data: { user },
    } = await client.auth.getUser();
    if (!user) return fail("not_signed_in", VOICE_MESSAGES.notAvailable, 401);
    const { data, error } = await client.rpc("hub_my_roles");
    const roles = z.array(z.string()).safeParse(data);
    if (error || !roles.success) return fail("not_available", VOICE_MESSAGES.notAvailable, 503);
    if (!voiceInputEnabledFor({ email: user.email ?? null, hasActiveRole: roles.data.length > 0 })) return fail("not_available", VOICE_MESSAGES.notAvailable, 404);
    userId = user.id;
  } catch {
    return fail("stream_unavailable", VOICE_MESSAGES.notAvailable, 503);
  }

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("bad_request", VOICE_MESSAGES.notAvailable, 400);
  const body = parsed.data;

  if (body.action === "finish") {
    const handle = readSessionHandle(apiKey(), userId, body.session);
    if (!handle) return fail("not_available", VOICE_MESSAGES.notAvailable, 404);
    const usageId = handle.usageId;
    // Billed by the server's clock since the row was claimed; body.seconds is the browser's count and only ever logged.
    const seconds = billedSessionSeconds(handle.startedAtMs, Date.now());
    let text = "";
    if (body.outcome === "send" && body.text.trim()) {
      const hints = await buildVoiceHints(body.location ?? null).catch(() => null);
      text = hints ? correctSpokenNames(body.text, hints.vocabulary) : body.text;
    }
    const sent = body.outcome === "send" && Boolean(text.trim());
    await finishVoiceUsage(client, usageId, {
      status: "succeeded",
      audioSeconds: seconds,
      httpStatus: 200,
      errorClass: body.outcome === "discard" ? "discarded" : sent ? null : "no_speech",
      latencyMs: Date.now() - started,
    });
    log("finished", { outcome: body.outcome, seconds: Math.round(seconds), reported: Math.round(body.seconds) });
    if (body.outcome === "discard") return Response.json({ ok: true }, { headers: NO_STORE });
    if (!sent) return fail("no_speech", VOICE_MESSAGES.nothingHeard, 422);
    return Response.json({ text, traceId: usageId }, { headers: NO_STORE });
  }

  // When the row is claimed (taken just before, so never later than the database's own time): "finish" bills the time
  // since then, signed into the handle so it cannot be moved.
  const claimedAt = Date.now();
  const start = await startVoiceUsage(client, SESSION_MAX_SECONDS);
  if (!start.ok) {
    if (start.reason === "unavailable") return fail("stream_unavailable", VOICE_MESSAGES.notAvailable, 503);
    log("refused", { code: `cap_${start.reason}` });
    if (start.reason === "minute") return fail("rate_minute", perMinuteMessage(start.retryAfterSeconds), 429, start.retryAfterSeconds);
    if (start.reason === "day") return fail("rate_day", VOICE_MESSAGES.personDay, 429, start.retryAfterSeconds);
    return fail("rate_company", VOICE_MESSAGES.companyDay, 429, start.retryAfterSeconds);
  }
  const minted = await mintStreamingToken({ fetch: globalThis.fetch, apiKey: apiKey() });
  if (!minted.ok) {
    await finishVoiceUsage(client, start.id, { status: "failed", audioSeconds: 0, httpStatus: minted.status ?? 0, errorClass: "token_failed", latencyMs: Date.now() - started });
    log("refused", { code: "token_failed", status: minted.status });
    return fail("stream_unavailable", VOICE_MESSAGES.notAvailable, 503);
  }
  log("started", {});
  return Response.json(
    { socketUrl: streamingSocketUrl(minted.token), session: signSessionHandle(apiKey(), userId, start.id, claimedAt), maxSeconds: SESSION_MAX_SECONDS },
    { headers: NO_STORE },
  );
}
