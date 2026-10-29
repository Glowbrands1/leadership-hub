"use server";

import { redirect } from "next/navigation";
import { hubAuthEnabled, safeNextPath } from "@/lib/hub-auth";
import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";

export type LoginState = { error?: string };

/** Email and password sign-in (invite-only: accounts are created by an administrator). */
export async function signIn(_prev: LoginState, form: FormData): Promise<LoginState> {
  if (!hubAuthEnabled(process.env)) return { error: "Sign-in is not configured for this environment." };
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  if (!email || !password) return { error: "Enter your email and password." };
  const config = supabaseConfig(process.env)!;
  const supabase = await createRequestClient(config);
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  // One message for every failure, so it cannot be used to find out who has an account.
  if (error) return { error: "That email and password did not work." };
  // Straight to the no-access page when the account has no active role.
  const { data: roles, error: rolesError } = await supabase.rpc("hub_my_roles");
  if (!rolesError && Array.isArray(roles) && roles.length === 0) redirect("/no-access");
  redirect(safeNextPath(form.get("next")));
}
