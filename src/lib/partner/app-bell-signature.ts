import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * ============================================================================
 * THE HUB'S BELL CARRIES ASK SUNNY'S AND ASK BUBBLES' NOTIFICATIONS (11 DEC 2026)
 * ============================================================================
 *
 * Pau, 11 Dec 2026: "i just need it to sync to leadership hub, the notification in sunny bubble and leadership hub so
 * maddie dont have to keep switching apps", "just like how its set up for coleen in approving forms", "she gets notified
 * in 1 app and syncs". The Hub's server asks each app's `/api/partner/hub-bell` for the signed-in person's bell, and
 * tells it when they read something here, signed with a secret only the two servers hold (HUB_BELL_SECRET_ASK_SUNNY /
 * _ASK_BUBBLES here; HUB_BELL_SECRET in each app). Its own secret and its own signature version, apart from the Google
 * reviews read and the L10 partner API, so a request signed for one is never accepted by another.
 *
 * The signature covers the caller id, the timestamp and the exact body; requests more than five minutes old or ahead
 * are refused.
 *
 * The same code as Ask Sunny's and Ask Bubbles' `src/lib/partner/hub-bell-signature.ts`: all three repositories' tests
 * check one fixed signature (HUB_BELL_SHARED_VECTOR), so a change to one that breaks the others fails CI.
 */
export const HUB_BELL_HEADERS = {
  caller: "x-hub-bell-caller",
  timestamp: "x-hub-bell-timestamp",
  signature: "x-hub-bell-signature",
} as const;

export const HUB_BELL_SIGNATURE_VERSION = "hub-bell-v1";
/** The only caller this route answers. */
export const HUB_BELL_CALLER = "leadership-hub";
export const HUB_BELL_MAX_SKEW_MS = 5 * 60_000;
export const HUB_BELL_MIN_SECRET_LENGTH = 32;

export function signHubBellRequest(secret: string, caller: string, timestamp: string, body: string): string {
  return createHmac("sha256", secret).update(`${HUB_BELL_SIGNATURE_VERSION}\n${caller}\n${timestamp}\n${body}`).digest("hex");
}

export function verifyHubBellRequest(input: {
  secret: string | undefined;
  caller: string | null;
  timestamp: string | null;
  signature: string | null;
  body: string;
  now: number;
}): boolean {
  const { secret, caller, timestamp, signature, body, now } = input;
  if (!secret || secret.length < HUB_BELL_MIN_SECRET_LENGTH) return false;
  if (caller !== HUB_BELL_CALLER) return false;
  if (!timestamp || !/^\d{13}$/.test(timestamp)) return false;
  if (Math.abs(now - Number(timestamp)) > HUB_BELL_MAX_SKEW_MS) return false;
  if (!signature || !/^[0-9a-f]{64}$/.test(signature)) return false;
  const expected = Buffer.from(signHubBellRequest(secret, caller, timestamp, body), "hex");
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

/** One fixed vector all three repositories check. */
export const HUB_BELL_SHARED_VECTOR = {
  secret: "test-secret-0123456789abcdef0123456789",
  caller: "leadership-hub",
  timestamp: "1795600000000",
  body: '{"email":"reviewer@example.com","action":"list","nonce":"n"}',
} as const;
