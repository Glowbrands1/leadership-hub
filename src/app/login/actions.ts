"use server";

import { redirect } from "next/navigation";
import { afterLoginPath, hubAuthEnabled } from "@/lib/hub-auth";
import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";

/** `email` comes back on failure so the form can keep what was typed (React resets the form after an action). */
export type LoginState = { error?: string; email?: string };

/** Email and password sign-in (invite-only: accounts are created by an administrator). */
export async function signIn(_prev: LoginState, form: FormData): Promise<LoginState> {
  const email = String(form.get("email") ?? "").trim();
  if (!hubAuthEnabled(process.env)) return { error: "Sign-in is not configured for this environment.", email };
  const password = String(form.get("password") ?? "");
  if (!email || !password) return { error: "Enter your email and password.", email };
  const config = supabaseConfig(process.env)!;
  const supabase = await createRequestClient(config);
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  // One message for every failure, so it cannot be used to find out who has an account.
  if (error) return { error: "That email and password did not work.", email };
  // Straight to the no-access page when the account has no active role.
  const { data: roles, error: rolesError } = await supabase.rpc("hub_my_roles");
  // A person whose roles are all meeting roles lands on /meetings; everyone else goes where they were going.
  redirect(afterLoginPath(form.get("next"), !rolesError && Array.isArray(roles) ? (roles as string[]) : ["unknown"]));
}
