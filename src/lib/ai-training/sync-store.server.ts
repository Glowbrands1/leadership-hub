import "server-only";

import { createClient } from "@supabase/supabase-js";
import type { ImportTable, ParsedImport } from "./import";
import type { StoreResult } from "./sync-receive";

/**
 * THE SECOND PLACE THE HUB USES ITS SUPABASE SECRET (SERVICE-ROLE) KEY (the first is the partner API,
 * src/lib/partner/service.server.ts). It is used only by /api/ai-training/sync, only after the shared sync key matched
 * and the rows passed validation, and it can call exactly one function: public.ai_training_sync_receive (migration
 * 20261225120000), which itself checks that the publishing editor is an AI Training editor in the Hub, by email. Never
 * a table, never another function, never Storage.
 */
export const SYNC_FUNCTION = "ai_training_sync_receive";

/** Whether the Hub's database settings for the sync are present (the receiver answers 404 without them). */
export function syncStoreReady(env: Record<string, string | undefined> = process.env): boolean {
  return !!env.LEADERSHIP_HUB_SUPABASE_URL && !!env.LEADERSHIP_HUB_SUPABASE_SECRET_KEY;
}

let client: ReturnType<typeof createClient> | null = null;
let clientFor = "";

export async function storeSync(actorEmail: string, bundle: Pick<ParsedImport, ImportTable>, env: Record<string, string | undefined> = process.env): Promise<StoreResult> {
  const url = env.LEADERSHIP_HUB_SUPABASE_URL;
  const serviceKey = env.LEADERSHIP_HUB_SUPABASE_SECRET_KEY;
  if (!url || !serviceKey) return { ok: false, status: 500, error: "the Leadership Hub's database is not connected" };
  if (!client || clientFor !== url + serviceKey) {
    client = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    clientFor = url + serviceKey;
  }
  const { data, error } = await client.rpc(SYNC_FUNCTION, { p_actor_email: actorEmail, p_bundle: bundle } as never);
  if (error || !data || typeof data !== "object") return { ok: false, status: 500, error: "the change could not be saved there" };
  const d = data as { ok?: unknown; status?: unknown; error?: unknown; counts?: unknown };
  if (d.ok === true) return { ok: true, counts: (d.counts ?? { tracks: 0, modules: 0, lessons: 0, pages: 0 }) as Record<ImportTable, number> };
  return { ok: false, status: typeof d.status === "number" ? d.status : 500, error: typeof d.error === "string" ? d.error : "the change could not be saved there" };
}
