"use server";

import { z } from "zod";
import { fixtureMode } from "@/lib/meetings/data.server";
import { changeAppUser } from "@/lib/people/app-users.server";
import { createLogin, setSignInBlocked, setTemporaryPassword, undoCreateLogin } from "@/lib/people/auth-admin.server";
import { actorEmails, loadHubPeople } from "@/lib/people/data.server";
import { APP_IDS, APP_NAMES, peoplePageOn, type AppId, type AppSave, type DistrictChange, type HubPeople, type SaveInput, type SaveLine, type SaveResult } from "@/lib/people/types";
import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";

/**
 * Saves one person across the three apps. Each is saved on its own, through its own checks, and reports its own line.
 * Every action first has the database confirm a hub admin is signed in (people_list), and every database change checks
 * again; Ask Sunny and Ask Bubbles check the same person's account there.
 */
const email = z.string().trim().toLowerCase().max(200).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
const id = z.uuid();
const appSave = z.object({
  id: id.nullable(),
  on: z.boolean(),
  wasOff: z.boolean(),
  role: z.string().max(60),
  scope: z.object({ level: z.string().max(20), primaryAreaId: z.string().max(80).nullable(), alsoCoversAreaIds: z.array(z.string().max(80)).max(60) }),
  followWoven: z.boolean().optional(),
});
const input = z.object({
  name: z.string().trim().min(1).max(80),
  email,
  hub: z.object({ id: id.nullable(), on: z.boolean(), roles: z.array(z.string().max(60)).max(30), meetings: z.record(z.string().max(60), z.enum(["attends", "opens", "none"])), emails: z.array(email).max(5) }).nullable(),
  sunny: appSave.nullable(),
  bubbles: appSave.nullable(),
});

const HUB = "hub" as const;
const NOT_ALLOWED: SaveResult = { lines: [{ app: HUB, ok: false, message: "Only Hub admins can manage people." }] };
const SAMPLE: SaveResult = { lines: [{ app: HUB, ok: false, message: "This is sample data: nothing was saved." }] };

/** The database's own refusals (20270115120000), in the page's words. */
const DB_MESSAGES: Record<string, string> = {
  "42501": "Only Hub admins can manage people.",
  PE001: "This account is turned off. Turn it on and save, then change it.",
  PE002: "Someone else in the Hub already has this name.",
  PE003: "You cannot take away your own admin access. Ask another Hub admin.",
  PE004: "A meeting needs at least one person on it.",
  PE006: "Choose two different SD L10s.",
  PE007: "Choose who owns the salon's rows.",
  PE008: "That SD L10 has no page yet. Open it once, then move the rows.",
  PE009: "That salon has no rows on this scorecard any more. Refresh the page.",
  PE010: "That salon already has rows on the other scorecard. Remove those first.",
  PE011: "The weeks on the two scorecards do not line up, so nothing was moved. Check the week dates on both pages.",
  PE005: "One of these email addresses is on another Hub account.",
};
const dbMessage = (code: string | undefined) => DB_MESSAGES[code ?? ""] ?? "The Hub could not save that. Nothing was changed there.";

async function hubRpc(fn: "people_save" | "people_set_disabled" | "people_note_password" | "people_move_sd_salon", args: Record<string, unknown>): Promise<string | null> {
  const supabase = await createRequestClient(supabaseConfig(process.env)!);
  const { error } = await supabase.rpc(fn, args);
  return error ? dbMessage(error.code) : null;
}

async function admin(): Promise<HubPeople | null> {
  if (!peoplePageOn(process.env)) return null;
  const res = await loadHubPeople();
  return res.ok ? res.hub : null;
}

async function saveHub(person: SaveInput, hub: NonNullable<SaveInput["hub"]>, all: HubPeople): Promise<{ line: SaveLine; password?: string }> {
  const line = (ok: boolean, message: string): SaveLine => ({ app: HUB, ok, message });
  const args = (userId: string) => ({ p_user: userId, p_name: person.name, p_roles: hub.roles, p_meetings: hub.meetings, p_emails: hub.emails });
  if (!hub.id) {
    if (!hub.on) return { line: line(true, "No Hub login.") };
    if (all.people.some((p) => p.email === person.email || p.emails.includes(person.email))) return { line: line(false, "This email already belongs to someone in the Hub.") };
    const login = await createLogin(person.email, person.name);
    if (!login.ok) return { line: line(false, login.message) };
    const problem = await hubRpc("people_save", args(login.id));
    if (problem) {
      const undone = await undoCreateLogin(login.id);
      return { line: line(false, undone ? problem : `${problem} A login with no access was left behind: open this person and save again.`) };
    }
    return { line: line(true, "Hub login created. Give them the temporary password below."), password: login.password };
  }
  const now = all.people.find((p) => p.id === hub.id);
  if (!now) return { line: line(false, "This person is no longer in the Hub. Refresh the page.") };
  if (!hub.on) {
    // The database first: their access is gone at once, whatever happens to the sign-in block. Repeating it is safe.
    const problem = await hubRpc("people_set_disabled", { p_user: hub.id, p_disabled: true });
    if (problem) return { line: line(false, problem) };
    const blocked = await setSignInBlocked(hub.id, true);
    return { line: blocked.ok ? line(true, "Hub access turned off. Their history is kept.") : line(false, "Their Hub access is off, but sign-in is not blocked yet. Save again to finish.") };
  }
  if (now.disabled) {
    const unblocked = await setSignInBlocked(hub.id, false);
    if (!unblocked.ok) return { line: line(false, unblocked.message) };
    const problem = await hubRpc("people_set_disabled", { p_user: hub.id, p_disabled: false });
    return { line: problem ? line(false, problem) : line(true, "Hub access is back on, with the roles and meetings they had.") };
  }
  const problem = await hubRpc("people_save", args(hub.id));
  return { line: problem ? line(false, problem) : line(true, "Saved.") };
}

async function saveApp(app: AppId, person: SaveInput, save: AppSave, actor: string[]): Promise<SaveLine> {
  const line = (ok: boolean, message: string): SaveLine => ({ app, ok, message });
  if (!save.id) {
    if (!save.on) return line(true, `No ${APP_NAMES[app]} account.`);
    const res = await changeAppUser(app, actor, { action: "invite", user: { email: person.email, displayName: person.name, role: save.role, scope: save.scope } });
    return res.ok ? line(true, "Invited. They get an email to set their password.") : line(false, res.message);
  }
  const res = await changeAppUser(app, actor, {
    action: "update",
    id: save.id,
    // Turning someone off changes nothing else, so turning them back on finds what they had.
    // "active" only for someone who was off: an invited person who has not signed in yet stays invited.
    ...(save.on && save.followWoven ? { followWoven: true } : {}),
    changes: save.on ? { displayName: person.name, role: save.role, scope: save.scope, ...(save.wasOff ? { status: "active" as const } : {}) } : { status: "disabled" },
  });
  return res.ok ? line(true, save.on ? "Saved." : "Turned off.") : line(false, res.message);
}

export async function savePersonAction(raw: SaveInput): Promise<SaveResult> {
  if (fixtureMode()) return SAMPLE;
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { lines: [{ app: HUB, ok: false, message: "Check the name and email addresses, then save again. Nothing was changed." }] };
  const all = await admin();
  if (!all) return NOT_ALLOWED;
  const person = parsed.data;
  const actor = actorEmails(all);
  const [hub, ...apps] = await Promise.all([
    person.hub ? saveHub(person, person.hub, all) : null,
    ...APP_IDS.map((app) => (person[app] ? saveApp(app, person, person[app]!, actor) : null)),
  ]);
  return { lines: [hub?.line ?? null, ...apps].filter((l): l is SaveLine => l !== null), ...(hub?.password ? { password: hub.password } : {}) };
}

/** A new temporary password for someone who is locked out of the Hub. */
export async function resetHubPasswordAction(userId: string): Promise<SaveResult> {
  if (!id.safeParse(userId).success) return NOT_ALLOWED;
  if (fixtureMode()) return SAMPLE;
  if (!(await admin())) return NOT_ALLOWED;
  // Checks the admin again and writes the record before anything changes.
  const problem = await hubRpc("people_note_password", { p_user: userId });
  if (problem) return { lines: [{ app: HUB, ok: false, message: problem }] };
  const res = await setTemporaryPassword(userId);
  return res.ok ? { lines: [{ app: HUB, ok: true, message: "New temporary password set. Their old one no longer works." }], password: res.password } : { lines: [{ app: HUB, ok: false, message: res.message }] };
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const districtChange = z.discriminatedUnion("action", [
  z.object({ action: z.literal("district_move"), locationIds: z.array(z.string().max(80)).min(1).max(60), district: z.string().trim().min(2).max(60), effective: day, managerId: id.nullable() }),
  z.object({ action: z.literal("district_manager"), district: z.string().max(80), managerId: id.nullable(), effective: day }),
  z.object({ action: z.literal("district_cancel"), id }),
]);

/** Changes one app's districts: a move, who runs one, or taking back a change that has not started. The app checks everything again. */
export async function changeDistrictAction(app: AppId, raw: DistrictChange): Promise<SaveResult> {
  if (fixtureMode()) return SAMPLE;
  const parsed = districtChange.safeParse(raw);
  if (!parsed.success || !APP_IDS.includes(app)) return { lines: [{ app: HUB, ok: false, message: "Check the district, the people and the first day, then save again. Nothing was changed." }] };
  const all = await admin();
  if (!all) return NOT_ALLOWED;
  const res = await changeAppUser(app, actorEmails(all), parsed.data);
  if (!res.ok) return { lines: [{ app, ok: false, message: res.message }] };
  return { lines: [{ app, ok: true, message: [parsed.data.action === "district_cancel" ? "Cancelled." : "Saved.", ...res.notes].join(" ") }] };
}

/** Moves one salon's scorecard rows, with their history, from one SD L10 to another. */
export async function moveScorecardAction(from: string, to: string, salon: string, owner: string): Promise<SaveResult> {
  if (fixtureMode()) return SAMPLE;
  if (![from, to, salon, owner].every((v) => typeof v === "string" && v.length <= 80)) return NOT_ALLOWED;
  if (!(await admin())) return NOT_ALLOWED;
  const problem = await hubRpc("people_move_sd_salon", { p_from: from, p_to: to, p_salon: salon, p_owner: owner });
  return { lines: [{ app: HUB, ok: !problem, message: problem ?? "Moved, with its history." }] };
}
