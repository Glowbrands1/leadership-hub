/**
 * Voice input limits for the Leadership Assistant's mic. Plain constants: the route, the browser and the tests all
 * read these. The database caps in supabase/migrations/20261214120000_voice_usage.sql (day zone:
 * 20261221120000_voice_usage_central_day.sql) use the same numbers and zone (voice-limits.test.ts checks that they match).
 */

/** Longest clip the browser records before it stops by itself. */
export const MAX_SECONDS = 60;
/** Shorter clips are not worth sending. */
export const MIN_SECONDS = 0.5;
/** Smaller uploads cannot hold speech. */
export const MIN_BYTES = 1024;
/** 60 s of Opus or AAC is well under this; anything larger is refused while it streams in. */
export const MAX_BYTES = 3 * 1024 * 1024;

/** Requests one person may start in any 60 seconds. */
export const PER_USER_PER_MINUTE = 10;
/** Requests one person may start in one Central day. */
export const PER_USER_PER_DAY = 120;
/** Seconds of audio one person may send in one Central day (30 minutes). */
export const PER_USER_AUDIO_SECONDS_PER_DAY = 1800;
/** Seconds of audio the whole company may send in one Central day (3 hours). */
export const COMPANY_AUDIO_SECONDS_PER_DAY = 10800;

/** The route's maxDuration (src/app/api/voice/route.ts writes the literal, as Next requires). */
export const ROUTE_MAX_SECONDS = 45;
/** How long one call to the speech provider may take. */
export const PROVIDER_TIMEOUT_MS = 28_000;
/** Retry only when at least this much of the route's time is left. */
export const RETRY_MIN_REMAINING_MS = 8_000;
/** Never wait longer than this before the one retry. */
export const RETRY_MAX_WAIT_MS = 2_000;
/** Budget rate per hour of audio: a buffer over the official Sync rate ($0.30/hr), spelling hints included. */
export const USD_PER_HOUR = 0.35;

/**
 * Day windows run midnight to midnight US Central (America/Chicago, the business's time zone), with daylight saving: a
 * day is 23 hours in March and 25 in November. The owner, 27 Nov 2026, asked whether the voice day should reset at
 * Manila or Central midnight: "central". The database's app.voice_day_start uses the same zone name.
 */
export const VOICE_DAY_TIME_ZONE = "America/Chicago";

const ZONE_PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: VOICE_DAY_TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function zoneParts(at: number): Record<string, string> {
  return Object.fromEntries(ZONE_PARTS.formatToParts(new Date(at)).map((part) => [part.type, part.value]));
}

/** The zone's wall clock at `at`, as if it were UTC, minus `at`: the zone's offset then, in ms (negative in Central). */
function zoneOffsetMs(at: number): number {
  const parts = zoneParts(at);
  const wall = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  return wall - Math.floor(at / 1000) * 1000;
}

/**
 * The start of the Central day that `at` falls in, as a UTC instant: the same as app.voice_day_start. Intl's zone
 * maths, never a fixed offset, so it is right on both sides of a daylight-saving change.
 */
export function voiceDayStart(at: Date): Date {
  const local = new Date(at.getTime() + zoneOffsetMs(at.getTime()));
  const midnightAsUtc = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  // Midnight's own offset (it can differ from `at`'s on a change day); twice, as the first guess may be an hour out.
  let start = midnightAsUtc - zoneOffsetMs(midnightAsUtc);
  start = midnightAsUtc - zoneOffsetMs(start);
  return new Date(start);
}

/** The Central calendar day (YYYY-MM-DD) that `at` counts in. */
export function voiceDay(at: Date): string {
  const parts = zoneParts(at.getTime());
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** Seconds until the next Central midnight (23, 24 or 25 hours after the day began), at least 1. */
export function secondsUntilNextVoiceDay(at: Date): number {
  const next = voiceDayStart(new Date(voiceDayStart(at).getTime() + 36 * 60 * 60 * 1000));
  return Math.max(1, Math.ceil((next.getTime() - at.getTime()) / 1000));
}

/** The browser's reported clip length, clamped as the database clamps it. */
export function clampClipSeconds(seconds: number): number {
  if (!Number.isFinite(seconds)) return MAX_SECONDS;
  return Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, seconds));
}
