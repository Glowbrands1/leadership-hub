import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * THE LEADERSHIP HUB'S PEOPLE PAGE CHANGES ASK SUNNY'S AND ASK BUBBLES' ACCOUNTS (Madeline, 28 Dec 2026: one page to add, edit and remove users
 * and choose which sites they access, "ideally" one user list).
 *
 * The Hub's SERVER asks each app's `/api/partner/hub-users`, signed with a secret only the two servers hold
 * (HUB_USERS_SECRET_ASK_SUNNY / _ASK_BUBBLES here; HUB_USERS_SECRET in each app). This route can create and disable
 * accounts, so it has its OWN secret and signature version: a request signed for the bell or the reviews is never
 * accepted here, and those secrets never open this. Requests more than two minutes old or ahead are refused.
 *
 * The same code as Ask Sunny's and Ask Bubbles' `src/lib/partner/hub-users-signature.ts`: all three
 * repositories' tests check one fixed signature (HUB_USERS_SHARED_VECTOR).
 */
export const HUB_USERS_HEADERS = {
  caller: "x-hub-users-caller",
  timestamp: "x-hub-users-timestamp",
  signature: "x-hub-users-signature",
} as const;

export const HUB_USERS_SIGNATURE_VERSION = "hub-users-v1";
/** The only caller this route answers. */
export const HUB_USERS_CALLER = "leadership-hub";
export const HUB_USERS_MAX_SKEW_MS = 2 * 60_000;
export const HUB_USERS_MIN_SECRET_LENGTH = 32;

export function signHubUsersRequest(secret: string, caller: string, timestamp: string, body: string): string {
  return createHmac("sha256", secret).update(`${HUB_USERS_SIGNATURE_VERSION}\n${caller}\n${timestamp}\n${body}`).digest("hex");
}

export function verifyHubUsersRequest(input: {
  secret: string | undefined;
  caller: string | null;
  timestamp: string | null;
  signature: string | null;
  body: string;
  now: number;
}): boolean {
  const { secret, caller, timestamp, signature, body, now } = input;
  if (!secret || secret.length < HUB_USERS_MIN_SECRET_LENGTH) return false;
  if (caller !== HUB_USERS_CALLER) return false;
  if (!timestamp || !/^\d{13}$/.test(timestamp)) return false;
  if (Math.abs(now - Number(timestamp)) > HUB_USERS_MAX_SKEW_MS) return false;
  if (!signature || !/^[0-9a-f]{64}$/.test(signature)) return false;
  const expected = Buffer.from(signHubUsersRequest(secret, caller, timestamp, body), "hex");
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

/** One fixed vector all three repositories check. */
export const HUB_USERS_SHARED_VECTOR = {
  secret: "test-secret-0123456789abcdef0123456789",
  caller: "leadership-hub",
  timestamp: "1798500000000",
  body: '{"actor":["admin@example.com"],"action":"list"}',
  signature: "783dec85f64c2c3ced715be9827b26297382ded81bffa35637c3f5a8409f5b76",
} as const;
