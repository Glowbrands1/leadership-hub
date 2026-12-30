import "server-only";

import { randomBytes } from "node:crypto";
import { z } from "zod";

import { DEFAULT_ASK_BUBBLES_URL, DEFAULT_ASK_SUNNY_URL, safeAppUrl } from "../app-links";
import { HUB_USERS_CALLER, HUB_USERS_HEADERS, HUB_USERS_MIN_SECRET_LENGTH, signHubUsersRequest } from "./app-users-signature";
import { APP_NAMES, type AppId, type AppResult, type DistrictChange } from "./types";

/**
 * The Hub's side of the People page's calls to Ask Sunny and Ask Bubbles (see `app-users-signature.ts`): one signed POST
 * to the app's `/api/partner/hub-users`, as the signed-in hub admin. The app finds that admin's own account there and
 * refuses unless it may manage users. Each app has its own secret, so one app's secret never signs for the other.
 *
 * Fails closed: without the app's secret its accounts are neither shown nor changed. Never logs a request or an answer.
 */
const TIMEOUT_MS = 15_000;

const APPS: Record<AppId, { secretEnv: string; url: () => string }> = {
  sunny: { secretEnv: "HUB_USERS_SECRET_ASK_SUNNY", url: () => safeAppUrl(process.env.NEXT_PUBLIC_ASK_SUNNY_URL, DEFAULT_ASK_SUNNY_URL) },
  bubbles: { secretEnv: "HUB_USERS_SECRET_ASK_BUBBLES", url: () => safeAppUrl(process.env.NEXT_PUBLIC_ASK_BUBBLES_URL, DEFAULT_ASK_BUBBLES_URL) },
};

const scope = z.object({ level: z.string(), primaryAreaId: z.string().nullable(), alsoCoversAreaIds: z.array(z.string()) });
const user = z.object({ id: z.string(), email: z.string(), displayName: z.string(), role: z.string(), status: z.enum(["invited", "active", "disabled"]), scope, held: z.boolean().optional() });
const option = z.object({ value: z.string(), label: z.string() });
const board = z.object({
  today: z.string(),
  earliest: z.string(),
  districts: z.array(z.object({ name: z.string(), manager: z.string().nullable(), locationIds: z.array(z.string()) })),
  unassigned: z.array(z.string()),
  changes: z.array(
    z.object({ id: z.string(), kind: z.enum(["move", "manager"]), locationId: z.string().nullable(), from: z.string().nullable(), to: z.string(), manager: z.string().nullable(), effective: z.string(), by: z.string(), started: z.boolean() }),
  ),
});
const directory = z.object({
  app: z.string(),
  actorId: z.string(),
  roles: z.array(option),
  levels: z.array(option),
  areas: z.array(z.object({ id: z.string(), name: z.string(), level: z.string() })),
  users: z.array(user),
  districts: board.nullish(),
});

export type AppUsersAction =
  | { action: "list" }
  | { action: "invite"; user: { email: string; displayName: string; role: string; scope: z.infer<typeof scope> } }
  | { action: "update"; id: string; changes: { displayName?: string; role?: string; status?: "active" | "disabled"; scope?: z.infer<typeof scope> }; followWoven?: boolean }
  | DistrictChange;

async function call(app: AppId, actor: readonly string[], action: AppUsersAction, fetchImpl: typeof fetch): Promise<{ ok: true; json: unknown } | { ok: false; message: string }> {
  const { secretEnv, url } = APPS[app];
  const name = APP_NAMES[app];
  const secret = process.env[secretEnv]?.trim();
  if (!secret || secret.length < HUB_USERS_MIN_SECRET_LENGTH) return { ok: false, message: `${name} is not connected to this page yet.` };
  const body = JSON.stringify({ actor, ...action, nonce: randomBytes(16).toString("base64url") });
  const timestamp = String(Date.now());
  try {
    const res = await fetchImpl(new URL("/api/partner/hub-users", url()), {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        "content-type": "application/json",
        [HUB_USERS_HEADERS.caller]: HUB_USERS_CALLER,
        [HUB_USERS_HEADERS.timestamp]: timestamp,
        [HUB_USERS_HEADERS.signature]: signHubUsersRequest(secret, HUB_USERS_CALLER, timestamp, body),
      },
      body,
    });
    const json = (await res.json().catch(() => null)) as { message?: unknown } | null;
    if (res.ok && json) return { ok: true, json };
    if (res.status === 404 || res.status === 401) return { ok: false, message: `${name} is not connected to this page yet.` };
    return { ok: false, message: typeof json?.message === "string" ? json.message.slice(0, 400) : `${name} could not do that just now. Try again in a minute.` };
  } catch {
    // It may have gone through there before the answer was lost, so this never says that nothing changed.
    return { ok: false, message: action.action === "list" ? `${name} could not be read just now.` : `${name} did not answer. Refresh the page to see whether it was saved.` };
  }
}

export async function loadAppUsers(app: AppId, actor: readonly string[], fetchImpl: typeof fetch = fetch): Promise<AppResult> {
  const res = await call(app, actor, { action: "list" }, fetchImpl);
  if (!res.ok) return res;
  const parsed = directory.safeParse(res.json);
  return parsed.success ? { ok: true, directory: parsed.data } : { ok: false, message: `${APP_NAMES[app]}'s users could not be read.` };
}

export async function changeAppUser(app: AppId, actor: readonly string[], action: Exclude<AppUsersAction, { action: "list" }>, fetchImpl: typeof fetch = fetch): Promise<{ ok: true; notes: string[] } | { ok: false; message: string }> {
  const res = await call(app, actor, action, fetchImpl);
  if (!res.ok) return res;
  // What the app says the admin should still look at, after a district change.
  const notes = z.object({ notes: z.array(z.string().max(400)).max(20) }).safeParse(res.json);
  return { ok: true, notes: notes.success ? notes.data.notes : [] };
}
