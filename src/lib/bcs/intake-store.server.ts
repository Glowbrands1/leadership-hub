import "server-only";

import { createClient } from "@supabase/supabase-js";
import type { BcsSaveInput, BcsStoreResult } from "./intake";

/**
 * Saves the nightly BCS upload with the Hub's Supabase secret (service-role) key, the same pattern as
 * src/lib/ai-training/sync-store.server.ts. Used only by /api/reporting/bcs-intake, only after the intake key matched and the
 * workbook passed the same checks and parser as a hub admin's Import. It calls exactly one function,
 * public.bcs_figures_import_machine (migration 20270103120000, executable by service_role only), which applies the same
 * validation and duplicate check as public.bcs_figures_import. Never a table, never another function, never Storage.
 */
export const BCS_MACHINE_IMPORT_FUNCTION = "bcs_figures_import_machine";

/** Whether the Hub's database settings for the intake are present (the route answers 404 without them). */
export function bcsIntakeStoreReady(env: Record<string, string | undefined> = process.env): boolean {
  return !!env.LEADERSHIP_HUB_SUPABASE_URL && !!env.LEADERSHIP_HUB_SUPABASE_SECRET_KEY;
}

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

export async function storeBcsIntake(input: BcsSaveInput, env: Record<string, string | undefined> = process.env): Promise<BcsStoreResult> {
  const c = serviceClient(env);
  if (!c) return { ok: false };
  const p = input.parsed;
  const { data, error } = await c.rpc(BCS_MACHINE_IMPORT_FUNCTION, { p_file_name: input.fileName, p_sha256: input.sha256, p_as_of: p.asOf, p_skipped: p.skipped, p_facts: p.facts } as never);
  if (error) {
    // Codes and the database's own validation message only: never the request, never a key.
    console.error("[bcs-intake] the upload was not saved:", error.code);
    return error.code === "22023" ? { ok: false, refused: error.message } : { ok: false };
  }
  return { ok: true, status: (data as { status?: string } | null)?.status === "duplicate" ? "duplicate" : "imported" };
}
