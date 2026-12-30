import "server-only";

import { connection } from "next/server";
import { canManageBrain, hubAuthEnabled } from "@/lib/hub-auth";
import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";
import type { Company } from "./autofill";
import type { BrainPersonRow } from "./people";

/** The signed-in person's roles, or null when unclear (signed out, sign-in off, roles unreadable), which counts as no. */
async function viewerRoles(): Promise<string[] | null> {
  await connection();
  const config = supabaseConfig(process.env);
  if (!config || !hubAuthEnabled(process.env)) return null;
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("hub_my_roles");
  return !error && Array.isArray(data) ? data : null;
}

/** The links: Hub admins and the Leadership L10. */
export const viewerCanManageBrain = async (): Promise<boolean> => canManageBrain(await viewerRoles());

/**
 * `manage` as above; `approve`, for the approvals: Hub admins, which the three leaders are. Never decided by name: a name
 * can come from sign-in details the person may edit.
 */
export async function viewerBrainAccess(): Promise<{ manage: boolean; approve: boolean }> {
  const roles = await viewerRoles();
  if (!roles || !canManageBrain(roles)) return { manage: false, approve: false };
  return { manage: true, approve: roles.includes("hub_admin") };
}

/** The signed-in person's name as the Hub's database has it, for the brain's record of who decided. */
async function viewerName(): Promise<string | null> {
  const config = supabaseConfig(process.env);
  if (!config) return null;
  const supabase = await createRequestClient(config);
  const { data } = await supabase.auth.getUser();
  if (!data.user) return null;
  return (await loadBrainPeople())?.find((p) => p.user_id === data.user!.id)?.name ?? null;
}

/** The name to record a decision under, or null when this person may not decide (or their name could not be read). */
export async function viewerApprover(): Promise<string | null> {
  return (await viewerBrainAccess()).approve ? viewerName() : null;
}

/** Calls one of this page's database functions as the signed-in person; the database checks them again. */
async function rpc(fn: "hub_brain_people" | "hub_brain_link_add" | "hub_brain_link_add_woven" | "hub_brain_link_revoked" | "hub_brain_companies" | "hub_brain_company_set", args?: Record<string, unknown>) {
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false as const };
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc(fn, args);
  if (error) console.error(`${fn} failed: ${error.code ?? "unknown"}`);
  return error ? { ok: false as const } : { ok: true as const, data: data as unknown };
}

export async function loadBrainPeople(): Promise<BrainPersonRow[] | null> {
  const [res, set] = await Promise.all([rpc("hub_brain_people"), rpc("hub_brain_companies")]);
  if (!res.ok || !Array.isArray(res.data)) return null;
  // Unreadable companies only mean the worked-out one is shown.
  const companies = (set.ok && set.data ? set.data : {}) as Record<string, Company>;
  return (res.data as BrainPersonRow[]).map((p) => ({ ...p, company: (p.user_id && companies[p.user_id]) || p.company || null }));
}

export const saveBrainCompany = async (userId: string, company: Company) => (await rpc("hub_brain_company_set", { p_user: userId, p_company: company })).ok;

export const saveBrainLink = async (person: BrainPersonRow, keyId: string) =>
  (person.user_id
    ? await rpc("hub_brain_link_add", { p_user: person.user_id, p_name: person.name, p_key_id: keyId })
    : await rpc("hub_brain_link_add_woven", { p_woven_id: person.woven_id, p_name: person.name, p_key_id: keyId })
  ).ok;

export const markBrainLinkRevoked = async (keyId: string) => {
  const res = await rpc("hub_brain_link_revoked", { p_key_id: keyId });
  return res.ok && res.data === true;
};
