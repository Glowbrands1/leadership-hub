import "server-only";

import { fixtureMode } from "@/lib/meetings/data.server";
import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";
import { loadAppUsers } from "./app-users.server";
import { FIXTURE_APPS, FIXTURE_HUB, FIXTURE_SCORECARDS } from "./fixture";
import type { AppId, AppResult, HubPeople, SdScorecard } from "./types";

/**
 * Reads the People page as the signed-in person: the database's people_list answers hub admins only, and each app checks
 * the same person's own account there. Their emails come from that list (the database's), never from the browser.
 */
export type PeopleData = { hub: HubPeople; apps: Record<AppId, AppResult>; /** null: could not be read, or their database update has not been run. */ scorecards: SdScorecard[] | null };
export type PeopleOutcome = { ok: true; data: PeopleData } | { ok: false; reason: "forbidden" | "not-set-up" | "unavailable" };

export async function loadHubPeople(): Promise<{ ok: true; hub: HubPeople } | { ok: false; reason: "forbidden" | "not-set-up" | "unavailable" }> {
  if (fixtureMode()) return { ok: true, hub: FIXTURE_HUB };
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, reason: "not-set-up" };
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("people_list");
  if (error) return { ok: false, reason: error.code === "42501" ? "forbidden" : error.code === "PGRST202" ? "not-set-up" : "unavailable" };
  return data && typeof data === "object" ? { ok: true, hub: data as HubPeople } : { ok: false, reason: "unavailable" };
}

/** Every address of the signed-in admin, for the apps to find their account by. */
export function actorEmails(hub: HubPeople): string[] {
  const me = hub.people.find((p) => p.id === hub.me);
  return me ? [me.email, ...me.emails] : [];
}

async function loadScorecards(): Promise<SdScorecard[] | null> {
  const supabase = await createRequestClient(supabaseConfig(process.env)!);
  const { data, error } = await supabase.rpc("people_sd_scorecards");
  return error || !Array.isArray(data) ? null : (data as SdScorecard[]);
}

export async function loadPeople(): Promise<PeopleOutcome> {
  const res = await loadHubPeople();
  if (!res.ok) return res;
  if (fixtureMode()) return { ok: true, data: { hub: res.hub, apps: FIXTURE_APPS, scorecards: FIXTURE_SCORECARDS } };
  const actor = actorEmails(res.hub);
  const [sunny, bubbles, scorecards] = await Promise.all([loadAppUsers("sunny", actor), loadAppUsers("bubbles", actor), loadScorecards()]);
  return { ok: true, data: { hub: res.hub, apps: { sunny, bubbles }, scorecards } };
}
