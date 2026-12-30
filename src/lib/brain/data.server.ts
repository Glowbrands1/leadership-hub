import "server-only";

import { connection } from "next/server";
import { canManageBrain, hubAuthEnabled } from "@/lib/hub-auth";
import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";
import type { BrainPersonRow } from "./people";

/** Hub admins and leadership only. Anything unclear (signed out, sign-in off, roles unreadable) is no. */
export async function viewerCanManageBrain(): Promise<boolean> {
  await connection();
  const config = supabaseConfig(process.env);
  if (!config || !hubAuthEnabled(process.env)) return false;
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("hub_my_roles");
  return !error && canManageBrain(data);
}

/** Calls one of this page's database functions as the signed-in person; the database checks them again. */
async function rpc(fn: "hub_brain_people" | "hub_brain_link_add" | "hub_brain_link_revoked", args?: Record<string, unknown>) {
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false as const };
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc(fn, args);
  if (error) console.error(`${fn} failed: ${error.code ?? "unknown"}`);
  return error ? { ok: false as const } : { ok: true as const, data: data as unknown };
}

export async function loadBrainPeople(): Promise<BrainPersonRow[] | null> {
  const res = await rpc("hub_brain_people");
  return res.ok && Array.isArray(res.data) ? (res.data as BrainPersonRow[]) : null;
}

export const saveBrainLink = async (userId: string, name: string, keyId: string) => (await rpc("hub_brain_link_add", { p_user: userId, p_name: name, p_key_id: keyId })).ok;

export const markBrainLinkRevoked = async (keyId: string) => {
  const res = await rpc("hub_brain_link_revoked", { p_key_id: keyId });
  return res.ok && res.data === true;
};
