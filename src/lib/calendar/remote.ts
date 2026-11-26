import { randomBytes } from "node:crypto";
import { PARTNER_HEADERS, MIN_SECRET_LENGTH, signPartnerRequest } from "@/lib/partner/signature";
import type { CalendarSource, SourceResult } from "./types";

/**
 * The Hub's calendar asks Ask Sunny and Ask Bubbles for ONE person's events (docs/calendar-design.md §3b):
 * POST <app>/api/partner/calendar, signed exactly like the L10 partner API (signature.ts) but as partner id
 * "leadership-hub", with the secret the Hub already shares with that app (HUB_PARTNER_SECRET_ASK_SUNNY = Ask Sunny's
 * HUB_PARTNER_SECRET). The partner id is in the signed text, so a Hub-signed request can never pass as the app's own.
 *
 * - 4-second timeout; a 404 (unknown email, no access) is "nothing for you there", not a failure.
 * - 60-second in-memory cache per (source, person, range); never shared between people, never stored.
 * The network call and the clock are injected, so this has no server-only imports and is tested with fakes.
 */
export const HUB_PARTNER_ID = "leadership-hub";
export const REMOTE_TIMEOUT_MS = 4_000;
export const CACHE_MS = 60_000;

export interface RemoteConfig {
  source: Exclude<CalendarSource, "leadership-hub">;
  baseUrl: string;
  secret: string;
}

/** The configured Ask apps: a base URL (server-side ASK_*_URL, else the sidebar's NEXT_PUBLIC_ASK_*_URL) and the shared secret. */
export function remoteConfigs(env: Record<string, string | undefined>): { configs: RemoteConfig[]; off: RemoteConfig["source"][] } {
  const configs: RemoteConfig[] = [];
  const off: RemoteConfig["source"][] = [];
  for (const [source, prefix] of [["ask-sunny", "ASK_SUNNY"], ["ask-bubbles", "ASK_BUBBLES"]] as const) {
    const raw = env[`${prefix}_URL`] || env[`NEXT_PUBLIC_${prefix}_URL`] || "";
    const secret = env[`HUB_PARTNER_SECRET_${prefix}`] ?? "";
    let baseUrl = "";
    try {
      const u = new URL(raw);
      if (u.protocol === "https:" || (u.protocol === "http:" && /^(localhost|127\.0\.0\.1)$/.test(u.hostname))) baseUrl = u.origin;
    } catch {
      /* not configured */
    }
    if (baseUrl && secret.length >= MIN_SECRET_LENGTH) configs.push({ source, baseUrl, secret });
    else off.push(source);
  }
  return { configs, off };
}

type Fetcher = (url: string, init: { method: "POST"; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ status: number; json: () => Promise<unknown> }>;

const cache = new Map<string, { at: number; result: SourceResult }>();

/** Tests only. */
export function clearRemoteCache() {
  cache.clear();
}

export async function fetchRemoteEvents(
  config: RemoteConfig,
  person: { email: string },
  range: { from: string; to: string },
  deps: { fetcher: Fetcher; now?: () => number; nonce?: () => string },
): Promise<SourceResult> {
  const now = deps.now ?? Date.now;
  const key = `${config.source}\n${person.email.trim().toLowerCase()}\n${range.from}\n${range.to}`;
  const hit = cache.get(key);
  if (hit && now() - hit.at < CACHE_MS) return hit.result;

  const body = JSON.stringify({ email: person.email.trim(), nonce: (deps.nonce ?? (() => randomBytes(18).toString("base64url")))(), from: range.from, to: range.to });
  const timestamp = String(now());
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REMOTE_TIMEOUT_MS);
  let result: SourceResult;
  try {
    const res = await deps.fetcher(`${config.baseUrl}/api/partner/calendar`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [PARTNER_HEADERS.partner]: HUB_PARTNER_ID,
        [PARTNER_HEADERS.timestamp]: timestamp,
        [PARTNER_HEADERS.signature]: signPartnerRequest(config.secret, HUB_PARTNER_ID, timestamp, body),
      },
      body,
      signal: controller.signal,
    });
    if (res.status === 404) result = { source: config.source, state: "ok", events: [] };
    else if (res.status !== 200) result = { source: config.source, state: "failed" };
    else {
      const json = (await res.json()) as { ok?: unknown; events?: unknown };
      result = json && json.ok === true && Array.isArray(json.events) ? { source: config.source, state: "ok", events: json.events as never } : { source: config.source, state: "failed" };
    }
  } catch {
    result = { source: config.source, state: "failed" };
  } finally {
    clearTimeout(timer);
  }
  // Failures are not cached: the next load tries again.
  if (result.state === "ok") cache.set(key, { at: now(), result });
  return result;
}
