import "server-only";

import { cookies } from "next/headers";
import { connection } from "next/server";
import { hubNavMode, isManagerOnly, type HubNavMode } from "@/lib/hub-auth";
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

/**
 * Which navigation to draw. "salon" and "maintenance" are the two groups Pau limited.
 * Anything unclear stays "full" (the proxy still refuses a request whose roles could not be read).
 * Fixture mode: the fixture-viewer cookie "manager" is meetings-only; everyone else sees the full menu.
 */
export async function viewerNavMode(): Promise<HubNavMode> {
  await connection();
  if (fixtureMode()) return (await cookies()).get("fixture-viewer")?.value === "manager" ? "managers" : "full";
  const config = supabaseConfig(process.env);
  if (!config) return "full";
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("hub_my_roles");
  if (error || !Array.isArray(data)) return "full";
  return hubNavMode(data as string[]);
}

/**
 * Whether the signed-in person has not yet changed the password an administrator set. Only a reminder:
 * the flag lives in their own profile data (user_metadata.password_changed_at, set by the change-password page),
 * so it is never used to decide access. Fixture mode: the "fixture-password" cookie says "changed" once done.
 */
export async function passwordNeverChanged(): Promise<boolean> {
  await connection();
  if (fixtureMode()) return (await cookies()).get("fixture-password")?.value !== "changed";
  const config = supabaseConfig(process.env);
  if (!config) return false;
  const supabase = await createRequestClient(config);
  const { data } = await supabase.auth.getUser();
  return !!data.user && !data.user.user_metadata?.password_changed_at;
}

/**
 * Whether the signed-in person holds the hub_admin role (used to offer "Restore this version"; the database and the
 * restore action both check again). Fixture mode: everyone is an admin except the "manager" and "restricted" viewers.
 */
export async function viewerIsAdmin(): Promise<boolean> {
  await connection();
  if (fixtureMode()) return !["manager", "restricted"].includes((await cookies()).get("fixture-viewer")?.value ?? "");
  const config = supabaseConfig(process.env);
  if (!config) return false;
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("hub_my_roles");
  return !error && Array.isArray(data) && (data as string[]).includes("hub_admin");
}

/** The signed-in person's account id (the Calendar panel's per-person key), or null when nobody is signed in. */
export async function viewerAccountId(): Promise<string | null> {
  await connection();
  if (fixtureMode()) return "fixture";
  const config = supabaseConfig(process.env);
  if (!config) return null;
  const supabase = await createRequestClient(config);
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}
