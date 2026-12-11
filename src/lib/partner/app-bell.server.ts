import "server-only";

import { randomBytes } from "node:crypto";

import { DEFAULT_ASK_BUBBLES_URL, DEFAULT_ASK_SUNNY_URL, safeAppUrl } from "../app-links";
import { parseAppBell, type AppBell } from "../notifications/app-bells";
import type { AppBellSource } from "../notifications/types";
import { HUB_BELL_CALLER, HUB_BELL_HEADERS, HUB_BELL_MIN_SECRET_LENGTH, signHubBellRequest } from "./app-bell-signature";

/**
 * The Hub's side of the bell sync (see `app-bell-signature.ts` and `lib/notifications/app-bells.ts`): one signed POST
 * to the app's `/api/partner/hub-bell`, for the signed-in person's own verified email only. Each app has its own secret
 * here, so one app's secret can never be used to sign for the other.
 *
 * Fails quiet: without the app's secret, or when the app is slow or down, the bell shows the Hub's own notes (and the
 * other app's) and nothing is said; the bell is on every page and must never wait long or break on an app.
 * Never logs the request or the answer.
 */
const TIMEOUT_MS = 4_000;

const APPS: Record<AppBellSource, { secretEnv: string; url: () => string }> = {
  sunny: { secretEnv: "HUB_BELL_SECRET_ASK_SUNNY", url: () => safeAppUrl(process.env.NEXT_PUBLIC_ASK_SUNNY_URL, DEFAULT_ASK_SUNNY_URL) },
  bubbles: { secretEnv: "HUB_BELL_SECRET_ASK_BUBBLES", url: () => safeAppUrl(process.env.NEXT_PUBLIC_ASK_BUBBLES_URL, DEFAULT_ASK_BUBBLES_URL) },
};

export type AppBellAction = { action: "list" } | { action: "read"; ids: string[] } | { action: "read_all" };

/** Whether the Hub is set up to reach this app's bell at all. */
export function appBellConnected(source: AppBellSource, env: Record<string, string | undefined> = process.env): boolean {
  const secret = env[APPS[source].secretEnv]?.trim();
  return !!secret && secret.length >= HUB_BELL_MIN_SECRET_LENGTH;
}

/**
 * The person's bell in that app, as it stands after the action. Null when it is not connected, did not answer, or the
 * person has no account there. `fetchImpl` is for tests.
 */
export async function askAppBell(source: AppBellSource, email: string, action: AppBellAction, fetchImpl: typeof fetch = fetch): Promise<AppBell | null> {
  const config = APPS[source];
  const secret = process.env[config.secretEnv]?.trim();
  if (!secret || secret.length < HUB_BELL_MIN_SECRET_LENGTH) return null;
  const baseUrl = config.url().replace(/\/+$/, "");
  const body = JSON.stringify({ email: email.trim().toLowerCase(), ...action, nonce: randomBytes(16).toString("base64url") });
  const timestamp = String(Date.now());
  try {
    const res = await fetchImpl(`${baseUrl}/api/partner/hub-bell`, {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        "content-type": "application/json",
        [HUB_BELL_HEADERS.caller]: HUB_BELL_CALLER,
        [HUB_BELL_HEADERS.timestamp]: timestamp,
        [HUB_BELL_HEADERS.signature]: signHubBellRequest(secret, HUB_BELL_CALLER, timestamp, body),
      },
      body,
    });
    if (!res.ok) return null;
    return parseAppBell(await res.json().catch(() => null), source, baseUrl);
  } catch {
    return null;
  }
}
