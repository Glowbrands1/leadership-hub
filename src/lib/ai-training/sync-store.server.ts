import "server-only";

import { createClient } from "@supabase/supabase-js";
import type { ImportTable, ParsedImport } from "./import";
import { toAssignments } from "./data.server";
import type { HubRoster, NotifyInput } from "./remote";
import type { StoreResult } from "./sync-receive";

/**
 * THE SECOND PLACE THE HUB USES ITS SUPABASE SECRET (SERVICE-ROLE) KEY (the first is the partner API,
 * src/lib/partner/service.server.ts). It is used only by /api/ai-training/sync, only after the shared sync key matched
 * and the rows passed validation, and it can call exactly one function: public.ai_training_sync_receive (migration
 * 20261225120000), which itself checks that the publishing editor is an AI Training editor in the Hub, by email. And, by
 * /api/ai-training/notify only, after the shared review key matched, public.ai_training_notify_remote (migration
 * 20261229120000): it rings AI Training reviewers' bells for work submitted in Ask Sunny / Ask Bubbles. And, by
 * /api/ai-training/submitters only, after the shared review key matched, public.ai_training_submitters (migration
 * 20270104120000): who submitted here, for those apps' Assignments trackers, and
 * public.ai_training_assignment_roster (migration 20270112120000): the roster, marks and periods they show. Never a table,
 * never another function, never Storage.
 */
export const SYNC_FUNCTION = "ai_training_sync_receive";

/** Whether the Hub's database settings for the sync are present (the receiver answers 404 without them). */
export function syncStoreReady(env: Record<string, string | undefined> = process.env): boolean {
  return !!env.LEADERSHIP_HUB_SUPABASE_URL && !!env.LEADERSHIP_HUB_SUPABASE_SECRET_KEY;
}

export const REMOTE_NOTIFY_FUNCTION = "ai_training_notify_remote";
export const SUBMITTERS_FUNCTION = "ai_training_submitters";
export const ROSTER_FUNCTION = "ai_training_assignment_roster";

let client: ReturnType<typeof createClient> | null = null;
let clientFor = "";

function serviceClient(env: Record<string, string | undefined>): ReturnType<typeof createClient> | null {
  const url = env.LEADERSHIP_HUB_SUPABASE_URL;
  const serviceKey = env.LEADERSHIP_HUB_SUPABASE_SECRET_KEY;
  if (!url || !serviceKey) return null;
  if (!client || clientFor !== url + serviceKey) {
    client = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    clientFor = url + serviceKey;
  }
  return client;
}

/** Rings the bell for work submitted in Ask Sunny / Ask Bubbles. True when the database took it. */
export async function storeRemoteNotify(input: NotifyInput, env: Record<string, string | undefined> = process.env): Promise<boolean> {
  const c = serviceClient(env);
  if (!c) return false;
  const { error } = await c.rpc(REMOTE_NOTIFY_FUNCTION, { p_app: input.app, p_submission: input.submissionId, p_lesson: input.lessonTitle, p_actor: input.submitterName } as never);
  if (error) console.error("[ai-training] the bell for a remote submission was not saved:", error.code, error.message);
  return !error;
}

/** Who submitted in the Hub since a day (name, status, time), for the Assignments trackers in Ask Sunny / Ask Bubbles. */
export async function loadSubmitters(since: string, env: Record<string, string | undefined> = process.env): Promise<unknown[]> {
  const c = serviceClient(env);
  if (!c) throw new Error("the Leadership Hub's database is not connected");
  const { data, error } = await c.rpc(SUBMITTERS_FUNCTION, { p_since: since } as never);
  if (error) throw new Error(`who submitted could not be read (${error.code}: ${error.message})`);
  return Array.isArray(data) ? data : [];
}

/** The function is not in the database (migration 20270112120000 not applied yet), in PostgREST's and Postgres' words. */
const NO_SUCH_FUNCTION = ["PGRST202", "42883"];

/** The roster, marks and periods for the other apps' trackers; null before the migration (they then keep their own). */
export async function loadRosterForApps(env: Record<string, string | undefined> = process.env): Promise<HubRoster | null> {
  const c = serviceClient(env);
  if (!c) throw new Error("the Leadership Hub's database is not connected");
  const { data, error } = await c.rpc(ROSTER_FUNCTION);
  if (error && NO_SUCH_FUNCTION.includes(error.code)) return null;
  if (error) throw new Error(`the roster could not be read (${error.code}: ${error.message})`);
  const { people, marks, periods } = toAssignments(data);
  return { people, marks, periods };
}

export async function storeSync(actorEmail: string, bundle: Pick<ParsedImport, ImportTable>, env: Record<string, string | undefined> = process.env): Promise<StoreResult> {
  const client = serviceClient(env);
  if (!client) return { ok: false, status: 500, error: "the Leadership Hub's database is not connected" };
  const { data, error } = await client.rpc(SYNC_FUNCTION, { p_actor_email: actorEmail, p_bundle: bundle } as never);
  if (error || !data || typeof data !== "object") return { ok: false, status: 500, error: "the change could not be saved there" };
  const d = data as { ok?: unknown; status?: unknown; error?: unknown; counts?: unknown };
  if (d.ok === true) return { ok: true, counts: (d.counts ?? { tracks: 0, modules: 0, lessons: 0, pages: 0 }) as Record<ImportTable, number> };
  return { ok: false, status: typeof d.status === "number" ? d.status : 500, error: typeof d.error === "string" ? d.error : "the change could not be saved there" };
}
