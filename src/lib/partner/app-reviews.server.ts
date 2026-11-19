import "server-only";

import { randomBytes } from "node:crypto";

import { DEFAULT_ASK_BUBBLES_URL, DEFAULT_ASK_SUNNY_URL, safeAppUrl } from "../app-links";
import type { ReviewsApp, ReviewsLoader } from "../assistant/google-reviews-tool";
import { HUB_REVIEWS_CALLER, HUB_REVIEWS_HEADERS, HUB_REVIEWS_MIN_SECRET_LENGTH, signHubReviewsRequest } from "./app-reviews-signature";

/**
 * The Hub's side of the Google reviews read (see `app-reviews-signature.ts`): one signed POST to the app's
 * `/api/partner/hub-reviews`. Each app has its own secret here, so one app's secret can never be used to sign for the
 * other. Fails closed: without the app's secret the assistant is told the reviews are not connected.
 *
 * Never logs the request or the answer (the answer quotes customers).
 */
const TIMEOUT_MS = 15_000;

const APPS: Record<ReviewsApp, { label: string; secretEnv: string; url: () => string }> = {
  sunny: { label: "Ask Sunny", secretEnv: "HUB_REVIEWS_SECRET_ASK_SUNNY", url: () => safeAppUrl(process.env.NEXT_PUBLIC_ASK_SUNNY_URL, DEFAULT_ASK_SUNNY_URL) },
  bubbles: { label: "Ask Bubbles", secretEnv: "HUB_REVIEWS_SECRET_ASK_BUBBLES", url: () => safeAppUrl(process.env.NEXT_PUBLIC_ASK_BUBBLES_URL, DEFAULT_ASK_BUBBLES_URL) },
};

/** `fetchImpl` is for tests; the assistant passes only the app and the question. */
export async function loadAppReviews(app: ReviewsApp, question: string, fetchImpl: typeof fetch = fetch): ReturnType<ReviewsLoader> {
  const config = APPS[app];
  const secret = process.env[config.secretEnv]?.trim();
  if (!secret || secret.length < HUB_REVIEWS_MIN_SECRET_LENGTH) return { ok: false, reason: `${config.label}'s Google reviews are not connected to the Hub yet.` };
  const body = JSON.stringify({ question, nonce: randomBytes(16).toString("base64url") });
  const timestamp = String(Date.now());
  try {
    const res = await fetchImpl(new URL("/api/partner/hub-reviews", config.url()), {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        "content-type": "application/json",
        [HUB_REVIEWS_HEADERS.caller]: HUB_REVIEWS_CALLER,
        [HUB_REVIEWS_HEADERS.timestamp]: timestamp,
        [HUB_REVIEWS_HEADERS.signature]: signHubReviewsRequest(secret, HUB_REVIEWS_CALLER, timestamp, body),
      },
      body,
    });
    const json = (await res.json().catch(() => null)) as { text?: unknown; figures?: unknown } | null;
    if (!res.ok || !json || typeof json.text !== "string") {
      return { ok: false, reason: res.status === 404 ? `${config.label}'s Google reviews are not connected to the Hub yet.` : `${config.label}'s Google reviews could not be read just now.` };
    }
    return { ok: true, text: json.text, figures: json.figures === true };
  } catch {
    return { ok: false, reason: `${config.label}'s Google reviews could not be read just now.` };
  }
}
