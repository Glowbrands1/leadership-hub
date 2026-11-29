import { randomBytes } from "node:crypto";

import { remoteConfigs } from "@/lib/calendar/remote";
import { PARTNER_HEADERS, signPartnerRequest } from "@/lib/partner/signature";

/**
 * ============================================================================
 * OPS ALERTS — a failure the Hub would otherwise keep to itself, told to the DEVELOPER only
 * ============================================================================
 *
 * Owner, 29 Nov 2026: Hub alerts "will only alert developer … send to sunny alerts". The Hub has no failure bell, so a
 * failure is signed and posted to Ask Sunny (`POST <ASK_SUNNY_URL>/api/partner/hub-ops-alert`, Ask Sunny's
 * `lib/ops/hub-alert.ts`), which rings exactly the accounts in Ask Sunny's OPS_ALERT_EMAILS, once a day per failure.
 *
 * `notifyOps(event)`:
 *   1. ALWAYS writes one structured log line, `{"event":"ops.alert","kind":…,"detail":…}` (Vercel's runtime logs).
 *   2. ALSO posts it to Ask Sunny, signed with the secret the calendar already uses (HUB_PARTNER_SECRET_ASK_SUNNY), when
 *      Ask Sunny is configured. Not configured, a timeout or a refusal: the log line says so, and nothing else happens.
 *   3. NEVER throws, and waits at most 4 seconds, so the job that raised it carries on.
 *   4. Sends the same kind and detail at most once an hour from one server instance (a calendar failure is seen on every
 *      page load); Ask Sunny then rings at most once a day for it.
 *
 * The kind always starts `hub_`; the detail is codes and counts only: never a name, an email, a file name or a figure.
 */
export const HUB_ALERT_PATH = "/api/partner/hub-ops-alert";
export const HUB_ALERT_TIMEOUT_MS = 4_000;
const KIND = /^hub_[a-z0-9_]{1,56}$/;

export interface OpsAlertEvent {
  /** A short stable code starting `hub_`, e.g. `hub_reporting_file_refused`. */
  kind: string;
  /** The bell's title; Ask Sunny prefixes "Leadership Hub:". */
  title: string;
  /** One or two sentences, codes and counts only. The same kind and detail are the same alert. */
  detail: string;
}

type Fetcher = (url: string, init: { method: "POST"; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ status: number }>;

export interface OpsAlertDeps {
  env?: Record<string, string | undefined>;
  fetcher?: Fetcher;
  now?: () => number;
  nonce?: () => string;
}

export type OpsAlertResult = "sent" | "not_configured" | "refused" | "unreachable" | "recently_sent";

export const HUB_ALERT_RESEND_MS = 60 * 60_000;
const lastSent = new Map<string, number>();

/** Tests only. */
export function clearOpsAlertThrottle(): void {
  lastSent.clear();
}

function log(line: Record<string, unknown>): void {
  console.error(JSON.stringify(line));
}

export async function notifyOps(event: OpsAlertEvent, deps: OpsAlertDeps = {}): Promise<OpsAlertResult> {
  const kind = KIND.test(event.kind) ? event.kind : "hub_unknown";
  const detail = event.detail.trim().slice(0, 600);
  log({ event: "ops.alert", app: "leadership-hub", kind, detail });

  const now = (deps.now ?? Date.now)();
  const key = `${kind}\n${detail}`;
  const previous = lastSent.get(key);
  if (previous !== undefined && now - previous < HUB_ALERT_RESEND_MS) return "recently_sent";

  const sunny = remoteConfigs(deps.env ?? process.env).configs.find((config) => config.source === "ask-sunny");
  if (!sunny) {
    log({ event: "ops.alert_not_sent", kind, reason: "not_configured" });
    return "not_configured";
  }
  const body = JSON.stringify({
    nonce: (deps.nonce ?? (() => randomBytes(18).toString("base64url")))(),
    kind,
    title: event.title.trim().slice(0, 120),
    detail,
  });
  const timestamp = String(now);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HUB_ALERT_TIMEOUT_MS);
  try {
    const fetcher: Fetcher = deps.fetcher ?? ((url, init) => fetch(url, init));
    const res = await fetcher(`${sunny.baseUrl}${HUB_ALERT_PATH}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [PARTNER_HEADERS.partner]: "leadership-hub",
        [PARTNER_HEADERS.timestamp]: timestamp,
        [PARTNER_HEADERS.signature]: signPartnerRequest(sunny.secret, "leadership-hub", timestamp, body),
      },
      body,
      signal: controller.signal,
    });
    if (res.status === 200) {
      lastSent.set(key, now);
      return "sent";
    }
    log({ event: "ops.alert_not_sent", kind, reason: "refused", status: res.status });
    return "refused";
  } catch (error) {
    log({ event: "ops.alert_not_sent", kind, reason: "unreachable", error: error instanceof Error ? error.name : typeof error });
    return "unreachable";
  } finally {
    clearTimeout(timer);
  }
}
