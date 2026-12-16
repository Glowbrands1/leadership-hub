import "server-only";

import { randomBytes } from "node:crypto";

import { DEFAULT_ASK_BUBBLES_URL, safeAppUrl } from "../app-links";
import type { BubblesReportsInput, BubblesReportsLoader } from "../assistant/bubbles-reports-tool";
import { HUB_REVIEWS_CALLER, HUB_REVIEWS_HEADERS, HUB_REVIEWS_MIN_SECRET_LENGTH, signHubReviewsRequest } from "./app-reviews-signature";

/**
 * The Hub's side of the Ask Bubbles Store Performance read (16 Dec 2026): one signed POST to Ask Bubbles'
 * `/api/partner/hub-reports`, signed exactly like the Google reviews read (`app-reviews.server.ts`) with
 * HUB_REVIEWS_SECRET_ASK_BUBBLES, so no new setting is needed. The body names `report: "store-performance"`, which Ask
 * Bubbles requires, so a reviews request can never be replayed as a reports request.
 *
 * Only a Hub admin or reporting viewer is let through (`mayRead`, the Financials rule): store figures are not for every
 * Hub user. Fails closed: without the secret the assistant is told the report is not connected. Never logs the request
 * or the answer.
 */
const TIMEOUT_MS = 20_000;
const LABEL = "Ask Bubbles' Store Performance report";

export interface AppReportsDeps {
  mayRead: () => Promise<boolean>;
  fetchImpl?: typeof fetch;
}

export async function loadBubblesStorePerformance(input: BubblesReportsInput, deps: AppReportsDeps): ReturnType<BubblesReportsLoader> {
  let allowed = false;
  try {
    allowed = await deps.mayRead();
  } catch {
    allowed = false;
  }
  if (!allowed) return { ok: false, reason: "This person's account does not have access to reporting (Hub admins and reporting viewers only). Do not guess the figures." };

  const secret = process.env.HUB_REVIEWS_SECRET_ASK_BUBBLES?.trim();
  if (!secret || secret.length < HUB_REVIEWS_MIN_SECRET_LENGTH) return { ok: false, reason: `${LABEL} is not connected to the Hub yet.` };

  const body = JSON.stringify({ report: "store-performance", ...input, nonce: randomBytes(16).toString("base64url") });
  const timestamp = String(Date.now());
  try {
    const res = await (deps.fetchImpl ?? fetch)(new URL("/api/partner/hub-reports", safeAppUrl(process.env.NEXT_PUBLIC_ASK_BUBBLES_URL, DEFAULT_ASK_BUBBLES_URL)), {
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
    const json = (await res.json().catch(() => null)) as { result?: unknown } | null;
    const result = json?.result;
    if (!res.ok || !result || typeof result !== "object" || Array.isArray(result)) {
      return { ok: false, reason: res.status === 404 ? `${LABEL} is not connected to the Hub yet.` : `${LABEL} could not be read just now.` };
    }
    return { ok: true, result: result as Record<string, unknown> };
  } catch {
    return { ok: false, reason: `${LABEL} could not be read just now.` };
  }
}
