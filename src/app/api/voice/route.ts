import { connection } from "next/server";
import { z } from "zod";
import { hubAuthEnabled, sameSiteRequest } from "@/lib/hub-auth";
import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";
import { buildVoiceHints, VOICE_PROMPT } from "@/lib/voice/keyterms";
import { correctSpokenNames } from "@/lib/voice/spoken-names";
import { perMinuteMessage, VOICE_MESSAGES, type VoiceErrorCode } from "@/lib/voice/messages";
import { AUDIO_MIME, readLimited, sniff } from "@/lib/voice/audio";
import { transcribeVoice } from "@/lib/voice/transcribe";
import { voiceInputEnabledFor, voiceSwitchOn } from "@/lib/voice/voice-config";
import { MAX_BYTES, MAX_SECONDS, MIN_BYTES, MIN_SECONDS } from "@/lib/voice/voice-limits";
import { finishVoiceUsage, startVoiceUsage } from "@/lib/voice/voice-usage";

/**
 * Voice input for the Leadership Assistant's chat box: a short recording in, the speech provider's text out. The text
 * only fills the chat box; the person checks it and presses Send, and the assistant route handles it like typing.
 * Authorizes itself (it does not rely on src/proxy.ts): same site, a signed-in Hub person with an active role, on the
 * VOICE_INPUT_USERS pilot list, with VOICE_INPUT_ENABLED on. Audio is held in memory for this request only; nothing
 * here stores or logs audio, text, names or the spelling hints. Logs carry counts and codes only.
 */
// No `export const runtime` or `dynamic`: Cache Components rejects them. Node.js is the default runtime.
export const maxDuration = 45;

const NO_STORE = { "Cache-Control": "no-store" };

/** Room for the multipart boundaries and the two small text fields around the audio. */
const ENVELOPE_BYTES = 16 * 1024;

const STATUS: Record<VoiceErrorCode, number> = {
  cross_site: 403,
  not_signed_in: 401,
  not_available: 404,
  bad_request: 400,
  too_long: 413,
  bad_audio: 415,
  no_speech: 422,
  rate_minute: 429,
  rate_day: 429,
  rate_company: 429,
  busy: 503,
  timeout: 504,
};

function fail(code: VoiceErrorCode, error: string, opts: { status?: number; retryAfterSeconds?: number } = {}) {
  const headers: Record<string, string> = { ...NO_STORE };
  if (opts.retryAfterSeconds) headers["Retry-After"] = String(opts.retryAfterSeconds);
  return Response.json(
    { error, code, ...(opts.retryAfterSeconds ? { retryAfterSeconds: opts.retryAfterSeconds } : {}) },
    { status: opts.status ?? STATUS[code], headers },
  );
}

function log(event: string, fields: Record<string, string | number | boolean | null>) {
  console.info(`[voice] ${event}`, JSON.stringify(fields));
}

type Person = { kind: "ok"; id: string; email: string | null; roles: string[]; client: Awaited<ReturnType<typeof createRequestClient>> } | { kind: "signed_out" } | { kind: "unconfigured" } | { kind: "error" };

/** The signed-in person, confirmed with Supabase Auth, and their roles from hub_my_roles (as src/proxy.ts reads them). */
async function identify(): Promise<Person> {
  const config = supabaseConfig(process.env);
  if (!hubAuthEnabled(process.env) || !config) return { kind: "unconfigured" };
  try {
    const client = await createRequestClient(config);
    const {
      data: { user },
    } = await client.auth.getUser();
    if (!user) return { kind: "signed_out" };
    const { data, error } = await client.rpc("hub_my_roles");
    const roles = z.array(z.string()).safeParse(data);
    if (error || !roles.success) return { kind: "error" };
    return { kind: "ok", id: user.id, email: user.email ?? null, roles: roles.data, client };
  } catch {
    return { kind: "error" };
  }
}

const GetAnswer = z.union([z.object({ enabled: z.literal(true), userKey: z.string().min(1).max(64) }).strict(), z.object({ enabled: z.literal(false) }).strict()]);

/** Whether to show the mic. `userKey` (the person's id) only keys their first-use choice in this browser. No secrets. */
export async function GET() {
  await connection(); // always answered at request time, never prerendered at build
  let answer: z.infer<typeof GetAnswer> = { enabled: false };
  if (voiceSwitchOn(process.env)) {
    const person = await identify();
    if (person.kind === "ok" && voiceInputEnabledFor({ email: person.email, hasActiveRole: person.roles.length > 0 })) {
      answer = { enabled: true, userKey: person.id };
    }
  }
  return Response.json(GetAnswer.parse(answer), { headers: NO_STORE });
}

const Fields = z
  .object({
    audio: z.instanceof(Blob),
    seconds: z
      .string()
      .regex(/^\d{1,3}(\.\d{1,3})?$/)
      .transform(Number),
    location: z
      .string()
      .regex(/^[a-z0-9-]{1,60}$/)
      .optional(),
  })
  .strict();

export async function POST(request: Request) {
  const started = Date.now();
  if (!sameSiteRequest(request.headers)) return fail("cross_site", VOICE_MESSAGES.notAvailable);

  if (!voiceSwitchOn(process.env)) return fail("not_available", VOICE_MESSAGES.notAvailable);
  const person = await identify();
  if (person.kind === "signed_out") return fail("not_signed_in", VOICE_MESSAGES.notAvailable);
  if (person.kind === "unconfigured") return fail("not_available", VOICE_MESSAGES.notAvailable);
  if (person.kind === "error") {
    log("refused", { code: "roles_unreadable" });
    return fail("not_available", VOICE_MESSAGES.notAvailable, { status: 503 });
  }
  if (!voiceInputEnabledFor({ email: person.email, hasActiveRole: person.roles.length > 0 })) return fail("not_available", VOICE_MESSAGES.notAvailable);

  const type = request.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data;\s*boundary=/i.test(type)) return fail("bad_request", VOICE_MESSAGES.badAudio);
  const raw = await readLimited(request.body, MAX_BYTES + ENVELOPE_BYTES);
  if (raw === "too_big") return fail("too_long", VOICE_MESSAGES.tooLong);

  let form: FormData;
  try {
    form = await new Response(raw, { headers: { "content-type": type } }).formData();
  } catch {
    return fail("bad_request", VOICE_MESSAGES.badAudio);
  }
  const keys = [...form.keys()];
  if (new Set(keys).size !== keys.length) return fail("bad_request", VOICE_MESSAGES.badAudio);
  const parsed = Fields.safeParse(Object.fromEntries(form.entries()));
  if (!parsed.success) return fail("bad_request", VOICE_MESSAGES.badAudio);
  const { audio, seconds, location } = parsed.data;

  if (audio.size > MAX_BYTES || seconds > MAX_SECONDS + 1) return fail("too_long", VOICE_MESSAGES.tooLong);
  if (audio.size < MIN_BYTES || seconds < MIN_SECONDS) return fail("no_speech", VOICE_MESSAGES.nothingHeard, { status: 400 });
  const declared = AUDIO_MIME[audio.type.split(";")[0].trim().toLowerCase()];
  const bytes = new Uint8Array(await audio.arrayBuffer());
  const actual = sniff(bytes);
  if (!declared || !actual || declared !== actual) return fail("bad_audio", VOICE_MESSAGES.badAudio);

  // The pending row comes before the vendor call, so a crash after this still counts.
  const start = await startVoiceUsage(person.client, seconds);
  if (!start.ok) {
    if (start.reason === "unavailable") {
      log("refused", { code: "usage_unavailable" });
      return fail("not_available", VOICE_MESSAGES.notAvailable, { status: 503 });
    }
    log("refused", { code: `cap_${start.reason}` });
    if (start.reason === "minute") return fail("rate_minute", perMinuteMessage(start.retryAfterSeconds), { retryAfterSeconds: start.retryAfterSeconds });
    if (start.reason === "day") return fail("rate_day", VOICE_MESSAGES.personDay, { retryAfterSeconds: start.retryAfterSeconds });
    return fail("rate_company", VOICE_MESSAGES.companyDay, { retryAfterSeconds: start.retryAfterSeconds });
  }

  const { keyterms, vocabulary } = await buildVoiceHints(location ?? null);
  const result = await transcribeVoice({ audio: bytes, mime: actual, keyterms, prompt: VOICE_PROMPT }, { fetch: globalThis.fetch, apiKey: process.env.ASSEMBLYAI_API_KEY ?? "", startedAt: started });
  const ok = result.status === 200 && result.errorClass === null;
  await finishVoiceUsage(person.client, start.id, {
    status: ok ? "succeeded" : "failed",
    audioSeconds: result.audioSeconds,
    httpStatus: result.status,
    errorClass: result.errorClass,
    latencyMs: Date.now() - started,
  });
  // Counts and codes only: never the audio, the text, a name or the spelling hints.
  log("transcribed", { status: result.status, errorClass: result.errorClass, retried: result.retried, bytes: bytes.byteLength, terms: keyterms.length, ms: Date.now() - started });

  if (ok) {
    if (!result.text.trim()) return fail("no_speech", VOICE_MESSAGES.nothingHeard);
    // Names spelled as the Hub spells them (the owner, 27 Nov 2026: "i said Curt, it spelled it as Kurt"): a heard word
    // that sounds like exactly one of this person's meeting people or salons is written that way. Still editable.
    return Response.json({ text: correctSpokenNames(result.text, vocabulary) }, { headers: NO_STORE });
  }
  switch (result.status) {
    case 0:
      return result.errorClass === "timeout" ? fail("timeout", VOICE_MESSAGES.timeout) : fail("busy", VOICE_MESSAGES.busy);
    case 400:
      return result.errorClass === "audio_too_short" ? fail("no_speech", VOICE_MESSAGES.nothingHeard, { status: 400 }) : fail("bad_audio", VOICE_MESSAGES.badAudio, { status: 400 });
    case 413:
      return fail("too_long", VOICE_MESSAGES.tooLong);
    case 415:
      return fail("bad_audio", VOICE_MESSAGES.badAudio);
    case 429:
    case 500:
    case 503:
      return fail("busy", VOICE_MESSAGES.busy);
    case 504:
      return fail("timeout", VOICE_MESSAGES.timeout);
    default:
      // 401 (the provider rejects our key), a bad answer, or anything unexpected.
      console.error("[voice] provider refused", JSON.stringify({ status: result.status, errorClass: result.errorClass }));
      return fail("not_available", VOICE_MESSAGES.notAvailable, { status: 503 });
  }
}
