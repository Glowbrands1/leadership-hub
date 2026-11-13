import "server-only";

import { createClient } from "@supabase/supabase-js";
import { MIN_SECRET_LENGTH } from "./signature";

/**
 * THE ONLY place the Hub uses its Supabase secret (service-role) key. It is read on the server, used only by the
 * partner API (/api/partner/l10), and can only call the partner functions below: never a table, never another
 * function. Those functions (supabase/migrations/20261130120000_l10_partner_access.sql) act for one person, found
 * by email, and refuse every meeting that is not on the database's allowlist (l10.partner_meetings).
 *
 * Nothing works unless the URL, the key and the calling partner's own secret are present: the API then answers 404
 * (fails closed). Each partner app has its OWN secret (HUB_PARTNER_SECRET_<PARTNER ID>, e.g.
 * HUB_PARTNER_SECRET_ASK_SUNNY), so one app's secret can never sign as another.
 */
export const PARTNER_FUNCTIONS = [
  "l10_partner_claim_nonce",
  "l10_partner_whoami",
  "l10_partner_load_meeting",
  "l10_partner_save_meeting",
  "l10_partner_end_meeting",
  "l10_partner_list_recaps",
  "l10_partner_history_list",
  "l10_partner_history_get",
  "l10_partner_history_range",
  "l10_partner_meeting_people",
  "l10_partner_notifications_list",
  "l10_partner_notifications_unread_count",
  "l10_partner_notifications_mark_read",
  "l10_partner_notifications_mark_all_read",
  "l10_partner_send_note",
  "l10_partner_delete_recap",
  "l10_partner_restore_recap",
] as const;
export type PartnerFunction = (typeof PARTNER_FUNCTIONS)[number];

export type PartnerRpc = (fn: PartnerFunction, args: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;

/** The environment variable holding one partner's secret: ask-sunny -> HUB_PARTNER_SECRET_ASK_SUNNY. */
export const partnerSecretName = (partnerId: string) => `HUB_PARTNER_SECRET_${partnerId.toUpperCase().replace(/-/g, "_")}`;

export function partnerConfig(env: Record<string, string | undefined>, partnerId: string) {
  const url = env.LEADERSHIP_HUB_SUPABASE_URL;
  const serviceKey = env.LEADERSHIP_HUB_SUPABASE_SECRET_KEY;
  if (!/^[a-z][a-z0-9-]{1,30}$/.test(partnerId)) return null;
  const secret = env[partnerSecretName(partnerId)];
  if (!url || !serviceKey || !secret || secret.length < MIN_SECRET_LENGTH) return null;
  return { url, serviceKey, secret };
}

let client: ReturnType<typeof createClient> | null = null;
let clientFor = "";

export function partnerRpc(config: { url: string; serviceKey: string }): PartnerRpc {
  if (!client || clientFor !== config.url + config.serviceKey) {
    client = createClient(config.url, config.serviceKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    clientFor = config.url + config.serviceKey;
  }
  const c = client;
  return async (fn, args) => {
    if (!(PARTNER_FUNCTIONS as readonly string[]).includes(fn)) return { data: null, error: { code: "42501", message: "not a partner function" } };
    const { data, error } = await c.rpc(fn, args as never);
    return { data, error: error ? { code: error.code, message: error.message } : null };
  };
}
