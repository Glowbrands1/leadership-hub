import "server-only";

import { cookies } from "next/headers";
import { connection } from "next/server";
import { isManagerOnly } from "@/lib/hub-auth";
import { fixtureMode } from "@/lib/meetings/data.server";
import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";

/**
 * Whether the signed-in person is meetings-only (every active role is a meeting role). Used only to
 * shape the navigation: the request proxy and the database enforce access. Anything unclear is "no",
 * which shows the full navigation (the proxy still redirects what they cannot open).
 * Fixture mode (synthetic, never production): the fixture-viewer cookie "manager" is meetings-only.
 */
export async function viewerIsManagerOnly(): Promise<boolean> {
  // Reading the session (Supabase checks its expiry against the clock) must happen at request time, never while prerendering the layout.
  await connection();
  if (fixtureMode()) return (await cookies()).get("fixture-viewer")?.value === "manager";
  const config = supabaseConfig(process.env);
  if (!config) return false;
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("hub_my_roles");
  return !error && Array.isArray(data) && isManagerOnly(data as string[]);
}
