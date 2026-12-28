import "server-only";

import { randomInt } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

/**
 * The People page's logins: the fourth reviewed reader of the Hub's Supabase secret (service-role) key
 * (partner.test.ts lists them all). It calls Supabase Auth's admin API only, and only to:
 *   - create a login with a temporary password (the way Hub logins are made today: no email is sent);
 *   - take back a login it just created, when its roles could not be saved;
 *   - set a new temporary password;
 *   - block or unblock sign-in.
 * Never a table, never a database function, never Storage, never a list of accounts. Every caller
 * (src/app/people/actions.ts) has already had the database confirm the signed-in person is a hub admin. The password goes
 * back to that admin once and is never stored or logged.
 */
type Env = Record<string, string | undefined>;

function authAdmin(env: Env) {
  const url = env.LEADERSHIP_HUB_SUPABASE_URL;
  const key = env.LEADERSHIP_HUB_SUPABASE_SECRET_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }).auth.admin;
}

// No 0/O, 1/l/I: it is read out or typed by hand.
const LETTERS = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** 16 random characters in groups of four (about 93 bits). */
export function temporaryPassword(): string {
  return Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join("")).join("-");
}

export type LoginResult<T = object> = ({ ok: true } & T) | { ok: false; message: string };
const NOT_SET_UP = "Logins cannot be changed here yet: the Hub's server key is not set.";

export async function createLogin(email: string, name: string, env: Env = process.env): Promise<LoginResult<{ id: string; password: string }>> {
  const admin = authAdmin(env);
  if (!admin) return { ok: false, message: NOT_SET_UP };
  const password = temporaryPassword();
  const { data, error } = await admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: name } });
  if (error || !data.user) return { ok: false, message: error?.code === "email_exists" ? "This email already has a Hub login." : "The Hub login could not be created. Try again in a minute." };
  return { ok: true, id: data.user.id, password };
}

/** Only for a login `createLogin` made moments ago whose roles could not be saved. */
export async function undoCreateLogin(id: string, env: Env = process.env): Promise<boolean> {
  const admin = authAdmin(env);
  return !!admin && !(await admin.deleteUser(id)).error;
}

export async function setTemporaryPassword(id: string, env: Env = process.env): Promise<LoginResult<{ password: string }>> {
  const admin = authAdmin(env);
  if (!admin) return { ok: false, message: NOT_SET_UP };
  const password = temporaryPassword();
  // Brings back the "change your temporary password" reminder (src/lib/access.server.ts).
  const { error } = await admin.updateUserById(id, { password, user_metadata: { password_changed_at: null } });
  return error ? { ok: false, message: "The password could not be changed. Try again in a minute." } : { ok: true, password };
}

export async function setSignInBlocked(id: string, blocked: boolean, env: Env = process.env): Promise<LoginResult> {
  const admin = authAdmin(env);
  if (!admin) return { ok: false, message: NOT_SET_UP };
  const { error } = await admin.updateUserById(id, { ban_duration: blocked ? "876000h" : "none" });
  return error ? { ok: false, message: "Sign-in could not be changed." } : { ok: true };
}
