import "server-only";

import { cookies } from "next/headers";
import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";
import { fixtureMode } from "./data.server";

/**
 * Whether the signed-in person may open the company org chart. The database decides:
 * public.l10_can_view_org_chart() (a draft migration, awaiting review) is true only for the
 * Leadership L10 role. Anything other than a clear "true" is a no, including errors.
 * Fixture mode (synthetic, never production): yes, unless the fixture-viewer cookie is "restricted" or "manager".
 */
export async function canViewOrgChart(): Promise<boolean> {
  if (fixtureMode()) return !["restricted", "manager"].includes((await cookies()).get("fixture-viewer")?.value ?? "");
  const config = supabaseConfig(process.env);
  if (!config) return false;
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("l10_can_view_org_chart");
  return !error && data === true;
}
