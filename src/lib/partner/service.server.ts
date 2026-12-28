import "server-only";

import { createClient } from "@supabase/supabase-js";
import { L10_BUCKET } from "@/lib/meetings/files";
import type { FilesClient } from "@/lib/meetings/files.server";
import { MIN_SECRET_LENGTH } from "./signature";

/**
 * One of the TWO places the Hub uses its Supabase secret (service-role) key (the other is AI Training's sync
 * receiver, src/lib/ai-training/sync-store.server.ts, which can call one function). It is read on the server, used only by the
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
  "l10_partner_attendee_removals",
  "l10_partner_attendee_additions",
  "l10_partner_notifications_list",
  "l10_partner_notifications_unread_count",
  "l10_partner_notifications_mark_read",
  "l10_partner_notifications_mark_all_read",
  "l10_partner_send_note",
  "l10_partner_delete_recap",
  "l10_partner_restore_recap",
  "l10_partner_calendar",
  "calendar_partner_reminders",
  "l10_partner_meeting_schedules",
  "l10_partner_set_meeting_schedule",
  "l10_partner_set_meeting_occurrence",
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

function serviceClient(config: { url: string; serviceKey: string }) {
  if (!client || clientFor !== config.url + config.serviceKey) {
    client = createClient(config.url, config.serviceKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    clientFor = config.url + config.serviceKey;
  }
  return client;
}

export function partnerRpc(config: { url: string; serviceKey: string }): PartnerRpc {
  const c = serviceClient(config);
  return async (fn, args) => {
    if (!(PARTNER_FUNCTIONS as readonly string[]).includes(fn)) return { data: null, error: { code: "42501", message: "not a partner function" } };
    const { data, error } = await c.rpc(fn, args as never);
    return { data, error: error ? { code: error.code, message: error.message } : null };
  };
}

/**
 * A REVIEWED WIDENING (QA, 13 Nov 2026): issue files from Ask Sunny's DM L10 tab. The Hub's own file code
 * (src/lib/meetings/files.server.ts) runs as the signed-in person, so the bucket's policies check the meeting role; a
 * partner request has no Hub session, so the service key signs Storage URLs instead. Only after the database said this
 * partner + email may open the meeting (ops.ts: whoami, through the allowlist and the role), and only:
 *   - the bucket l10-files, and only paths under "<meetingKey>/" (the Hub's own path rules then apply inside);
 *   - a one-time upload address (Supabase fixes its lifetime at 2 hours, the same as the Hub's own uploads) and signed
 *     read links of at most 60 seconds (the Hub's page uses 1 hour; a partner link is opened at once);
 *   - never list, never delete, never upload or download through the key itself.
 * Nothing else may use the key for Storage: partner.test.ts enforces it.
 */
export const PARTNER_READ_SECONDS = 60;

export function partnerFilesClient(config: { url: string; serviceKey: string }, meetingKey: string, uploadedBy: string | null): FilesClient {
  const inside = (path: string) => typeof path === "string" && path.startsWith(`${meetingKey}/`) && !path.includes("..");
  const refused = { data: null, error: { message: "forbidden" } };
  const bucket = serviceClient(config).storage.from(L10_BUCKET);
  return {
    auth: { getUser: async () => ({ data: { user: { user_metadata: uploadedBy ? { full_name: uploadedBy } : {}, email: null } } }) },
    storage: {
      from(name: string) {
        return {
          createSignedUploadUrl: async (path: string) => (name === L10_BUCKET && inside(path) ? bucket.createSignedUploadUrl(path) : refused),
          createSignedUrl: async (path: string, expiresIn: number, options?: { download?: string | boolean }) =>
            name === L10_BUCKET && inside(path) ? bucket.createSignedUrl(path, Math.min(expiresIn, PARTNER_READ_SECONDS), options) : refused,
        };
      },
    },
  };
}
