"use server";

import { refresh } from "next/cache";
import { applyHvacUpdate, type HvacUpdateInput } from "@/lib/salon/edit.server";
import type { EditResult } from "@/lib/salon/edit";
import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";

/**
 * Saves one HVAC unit change. Runs as the signed-in person through the database
 * function public.salon_update_hvac_unit; the role, version and value checks are the
 * database's. Anyone can POST to a Server Action, so nothing here relies on the page
 * having hidden the controls.
 *
 * refresh() re-renders the page with fresh data (it reads the database on every
 * request, nothing is cached), so a saved change, or the newer version behind a
 * conflict, shows straight away.
 */
export async function updateHvacUnit(input: HvacUpdateInput): Promise<EditResult> {
  const config = supabaseConfig(process.env);
  if (process.env.SALON_DATA_SOURCE !== "supabase" || !config) {
    return { ok: false, error: { kind: "forbidden", message: "Editing is not turned on in this environment." } };
  }
  const result = await applyHvacUpdate(await createRequestClient(config), input);
  if (result.ok || result.error.kind === "conflict") refresh();
  return result;
}
