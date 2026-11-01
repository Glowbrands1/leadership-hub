"use server";

import { cookies } from "next/headers";
import { hubAuthEnabled } from "@/lib/hub-auth";
import { fixtureMode } from "@/lib/meetings/data.server";
import { checkNewPassword, createAttemptLimiter, PASSWORD_MESSAGES } from "@/lib/password";
import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";

export type PasswordState = { error?: string; done?: boolean };

const limiter = createAttemptLimiter();
const WRONG = "Your current password was not correct.";
const LOCKED = "Too many tries. Please wait a few minutes and try again.";
const FAILED = "Your password could not be changed. Try a different password, or try again in a minute.";

/**
 * Change the signed-in person's own password. The current password is checked first (a fresh sign-in), then
 * the new one is set and every other device is signed out. Nothing about either password is stored, returned or logged.
 */
export async function changePassword(_prev: PasswordState, form: FormData): Promise<PasswordState> {
  const current = String(form.get("current") ?? "");
  const next = String(form.get("next") ?? "");
  const confirm = String(form.get("confirm") ?? "");
  const problem = checkNewPassword(current, next, confirm);
  if (problem) return { error: PASSWORD_MESSAGES[problem] };

  // Synthetic fixture mode (never production): same rules, no account behind it, so the page can be tried out.
  if (fixtureMode()) {
    const id = `fixture-${(await cookies()).get("fixture-viewer")?.value ?? "user"}`;
    if (limiter.locked(id, Date.now())) return { error: LOCKED };
    if (current !== "fixture-password") {
      limiter.fail(id, Date.now());
      return { error: WRONG };
    }
    limiter.clear(id);
    (await cookies()).set("fixture-password", "changed", { path: "/", httpOnly: true, sameSite: "lax" });
    return { done: true };
  }

  if (!hubAuthEnabled(process.env)) return { error: "Sign-in is not configured for this environment." };
  const supabase = await createRequestClient(supabaseConfig(process.env)!);
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!user?.email) return { error: "Please sign in again, then change your password." };

  if (limiter.locked(user.id, Date.now())) return { error: LOCKED };
  const verified = await supabase.auth.signInWithPassword({ email: user.email, password: current });
  if (verified.error) {
    limiter.fail(user.id, Date.now());
    return { error: WRONG };
  }
  // password_changed_at only quiets the "change your temporary password" reminder; it is never used for access.
  const updated = await supabase.auth.updateUser({ password: next, data: { password_changed_at: new Date().toISOString() } });
  if (updated.error) return { error: FAILED };
  limiter.clear(user.id);
  // Keep this device signed in; end every other session. If that call fails the password is still changed.
  await supabase.auth.signOut({ scope: "others" });
  return { done: true };
}
