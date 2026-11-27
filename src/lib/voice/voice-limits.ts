/**
 * Voice input limits for the Leadership Assistant's mic. Plain constants: the route, the browser and the tests all
 * read these. The database caps in supabase/migrations/20261214120000_voice_usage.sql use the same numbers
 * (voice-limits.test.ts checks that they match).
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
/** Requests one person may start in one Manila day. */
export const PER_USER_PER_DAY = 120;
/** Seconds of audio one person may send in one Manila day (30 minutes). */
export const PER_USER_AUDIO_SECONDS_PER_DAY = 1800;
/** Seconds of audio the whole company may send in one Manila day (3 hours). */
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

/** Day windows start at Manila midnight (Asia/Manila is UTC+8 all year, no daylight saving). */
export const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

/** The start of the Manila day that `at` falls in, as a UTC instant. */
export function manilaDayStart(at: Date): Date {
  const local = at.getTime() + MANILA_OFFSET_MS;
  const day = local - (((local % 86_400_000) + 86_400_000) % 86_400_000);
  return new Date(day - MANILA_OFFSET_MS);
}

/** The Manila calendar day (YYYY-MM-DD) that `at` counts in. */
export function manilaDay(at: Date): string {
  return new Date(at.getTime() + MANILA_OFFSET_MS).toISOString().slice(0, 10);
}

/** Seconds until the next Manila midnight, at least 1. */
export function secondsUntilManilaMidnight(at: Date): number {
  return Math.max(1, Math.ceil((manilaDayStart(at).getTime() + 86_400_000 - at.getTime()) / 1000));
}

/** The browser's reported clip length, clamped as the database clamps it. */
export function clampClipSeconds(seconds: number): number {
  if (!Number.isFinite(seconds)) return MAX_SECONDS;
  return Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, seconds));
}
