import { hubNavMode } from "@/lib/hub-auth";

/**
 * The People page's data (Madeline, 28 Dec 2026: one page to add, edit and remove users, set role and permissions, assign
 * district, stores and meetings, and choose the sites each person can access). The Hub, Ask Sunny and Ask Bubbles keep
 * their own accounts and passwords; this page shows them as one list and changes each through its own checks. Pure.
 */
export type AppId = "sunny" | "bubbles";
export const APP_IDS: readonly AppId[] = ["sunny", "bubbles"];
export const APP_NAMES: Record<AppId, string> = { sunny: "Ask Sunny", bubbles: "Ask Bubbles" };

/** On the meeting's list; or able to open it without being on the list; or neither. */
export type MeetingAccess = "attends" | "opens" | "none";

export interface HubAccount {
  id: string;
  email: string;
  name: string | null;
  /** Their other email addresses (app.user_email_aliases). */
  emails: string[];
  disabled: boolean;
  signedIn: boolean;
  /** Every role that is not a meeting's. */
  roles: string[];
  /** Every active role as sign-in reads it, meeting roles included. */
  held: string[];
  meetings: Record<string, "attends" | "opens">;
}
export interface HubPeople {
  me: string;
  roles: string[];
  meetings: { key: string; name: string; role: string }[];
  people: HubAccount[];
}

export interface AppScope {
  level: string;
  primaryAreaId: string | null;
  alsoCoversAreaIds: string[];
}
export interface AppAccount {
  id: string;
  email: string;
  displayName: string;
  role: string;
  status: "invited" | "active" | "disabled";
  scope: AppScope;
  /** Role and area were set on this page, so the nightly Woven sync leaves them alone. */
  held?: boolean;
}
/** An app's districts today, and the saved changes to them. The app keeps them; the Hub keeps no copy. */
export interface DistrictBoard {
  today: string;
  /** The earliest first day a change may have. */
  earliest: string;
  districts: { name: string; manager: string | null; locationIds: string[] }[];
  /** Salons or stores in no district. */
  unassigned: string[];
  changes: { id: string; kind: "move" | "manager"; locationId: string | null; from: string | null; to: string; manager: string | null; effective: string; by: string; started: boolean }[];
}
export type DistrictChange =
  | { action: "district_move"; locationIds: string[]; district: string; effective: string; managerId: string | null }
  | { action: "district_manager"; district: string; managerId: string | null; effective: string }
  | { action: "district_cancel"; id: string };
/** An STC SD L10 and the salons that have rows on its scorecard. */
export interface SdScorecard {
  key: string;
  name: string;
  salons: string[];
}
/** What an app answers: its own role names and areas come with it, so the Hub keeps no copy. */
export interface AppDirectory {
  app: string;
  actorId: string;
  roles: { value: string; label: string }[];
  levels: { value: string; label: string }[];
  areas: { id: string; name: string; level: string }[];
  users: AppAccount[];
  /** null: the app's database update for districts has not been run. */
  districts?: DistrictBoard | null;
}
export type AppResult = { ok: true; directory: AppDirectory } | { ok: false; message: string };

export interface Person {
  /** Stable within one load: the Hub account's id, or the app's email. */
  key: string;
  name: string;
  /** The Hub sign-in email, or the app's when they have no Hub account. */
  email: string;
  hub: HubAccount | null;
  sunny: AppAccount | null;
  bubbles: AppAccount | null;
  /** Someone else in the list with this exact name: probably the same person under another email. */
  sameName: string | null;
}

const norm = (v: string) => v.trim().toLowerCase();

/** One row per person: the Hub's accounts, each with the app accounts under any of their emails, then everyone only in an app. */
export function mergePeople(hub: readonly HubAccount[], apps: Partial<Record<AppId, readonly AppAccount[]>>): Person[] {
  const rows: Person[] = hub.map((h) => ({ key: h.id, name: h.name ?? h.email, email: norm(h.email), hub: h, sunny: null, bubbles: null, sameName: null }));
  const byEmail = new Map<string, Person>();
  // Sign-in emails first, so another person's extra address can never take the row of the person it signs in.
  for (const r of rows) byEmail.set(r.email, r);
  for (const r of rows) for (const e of r.hub!.emails) if (!byEmail.has(norm(e))) byEmail.set(norm(e), r);
  for (const app of APP_IDS) {
    // The sign-in email's own account first, then the ones under their other addresses.
    const accounts = [...(apps[app] ?? [])].sort((a, b) => Number(byEmail.get(norm(b.email))?.email === norm(b.email)) - Number(byEmail.get(norm(a.email))?.email === norm(a.email)));
    for (const account of accounts) {
      const row = byEmail.get(norm(account.email));
      if (row && !row[app]) {
        row[app] = account;
        continue;
      }
      const own: Person = { key: `${app}:${norm(account.email)}`, name: account.displayName || account.email, email: norm(account.email), hub: null, sunny: null, bubbles: null, sameName: null };
      own[app] = account;
      rows.push(own);
      if (!row) byEmail.set(own.email, own);
    }
  }
  const names = new Map<string, Person[]>();
  for (const r of rows) names.set(norm(r.name), [...(names.get(norm(r.name)) ?? []), r]);
  for (const r of rows) r.sameName = names.get(norm(r.name))!.find((o) => o !== r)?.email ?? null;
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

/** Whether any of their accounts still works. */
export const isOff = (p: Person) =>
  (!p.hub || p.hub.disabled) && (!p.sunny || p.sunny.status === "disabled") && (!p.bubbles || p.bubbles.status === "disabled");

/** Whether they can use one of the three sites today (an invitation counts). A Hub login with no role opens nothing. */
export const usesApp = (p: Person, app: "hub" | AppId) =>
  app === "hub" ? !!p.hub && !p.hub.disabled && p.hub.held.length > 0 : !!p[app] && p[app]!.status !== "disabled";
/** QA's own logins (qa.sunny.sd1@example.com): example.com can never be a real person's address. */
export const isTestAccount = (p: Person) => /^qa\..+@example\.com$/i.test(p.email);
export const hasAccess = (p: Person) => usesApp(p, "hub") || usesApp(p, "sunny") || usesApp(p, "bubbles");

export const HUB_ROLE_LABELS: Record<string, { label: string; hint: string }> = {
  hub_admin: { label: "Hub admin", hint: "Opens everything, and can manage people here." },
  salon_viewer: { label: "Salon Details", hint: "Salon Details, Leases and AI Training." },
  reporting_viewer: { label: "Reporting", hint: "The Reporting tab." },
  ai_training_editor: { label: "AI Training editor", hint: "Edits lessons and reviews submissions." },
  notes_watch_all: { label: "Hears every meeting", hint: "Bell updates from every meeting they can open." },
  salon_editor: { label: "Salon editor", hint: "Reserved: it does nothing yet." },
};
export const hubRoleLabel = (role: string) => HUB_ROLE_LABELS[role]?.label ?? role.replace(/_/g, " ");

/**
 * What a set of Hub roles really opens, by the same rule the sign-in gate uses (src/lib/hub-auth.ts). Shown before saving,
 * because one extra role turns a limited person (Salon Details only, or meetings only) into someone with the whole menu.
 */
export function hubAccessSummary(roles: readonly string[]): string {
  if (roles.length === 0) return "No access to the Hub.";
  if (roles.includes("hub_admin")) return "Everything in the Hub, and this page.";
  switch (hubNavMode(roles)) {
    case "managers":
      return "Only their meetings, the calendar and AI Training.";
    case "salon":
      return "Only Salon Details, Leases and AI Training.";
    case "maintenance":
      return "Only Salon Details, Leases, AI Training and the Maintenance L10.";
    default:
      return "The whole Hub menu, Business Plan and Financials included.";
  }
}
/** True when a change lifts someone from a limited view to the whole menu. */
export const opensWholeHub = (before: readonly string[], after: readonly string[]) =>
  hubNavMode(after) === "full" && after.length > 0 && !(before.length > 0 && hubNavMode(before) === "full");

/** The Hub roles someone would hold after these edits. */
export function rolesAfter(held: readonly string[], roles: readonly string[], changes: Record<string, MeetingAccess>, meetings: HubPeople["meetings"]): string[] {
  const out = new Set([...held.filter((r) => r.startsWith("meeting_")), ...roles]);
  for (const m of meetings) {
    if (changes[m.key] === "none") out.delete(m.role);
    else if (changes[m.key]) out.add(m.role);
  }
  return [...out];
}

/** "District Manager · Omaha NE + 2" for an app account. */
export function appSummary(account: AppAccount, directory: Pick<AppDirectory, "roles" | "levels" | "areas"> | null): string {
  const role = directory?.roles.find((r) => r.value === account.role)?.label ?? account.role;
  const { level, primaryAreaId, alsoCoversAreaIds } = account.scope;
  const area = level === "global" ? (directory?.levels.find((l) => l.value === "global")?.label ?? "All") : (directory?.areas.find((a) => a.id === primaryAreaId)?.name ?? primaryAreaId ?? "");
  return `${role} · ${area}${alsoCoversAreaIds.length ? ` + ${alsoCoversAreaIds.length}` : ""}`;
}

/** PEOPLE_PAGE=on shows the page and its link to hub admins. Anything else (unset, a typo) and it does not exist. */
export const peoplePageOn = (env: Record<string, string | undefined>): boolean => env.PEOPLE_PAGE === "on";

/* ── What the page sends to be saved ──────────────────────── */

export interface SaveInput {
  name: string;
  email: string;
  /** null: nothing about the Hub changes. */
  hub: null | { id: string | null; on: boolean; roles: string[]; meetings: Record<string, MeetingAccess>; emails: string[] };
  sunny: null | AppSave;
  bubbles: null | AppSave;
}
export interface AppSave {
  id: string | null;
  on: boolean;
  /** Their account there was turned off when the page loaded, so saving it on turns it back on. */
  wasOff: boolean;
  role: string;
  scope: AppScope;
  /** Woven may update their role and area again. */
  followWoven?: boolean;
}
/** One line per app: what happened there. Each app is saved on its own, so one can fail while the others are done. */
export interface SaveLine {
  app: "hub" | AppId;
  ok: boolean;
  message: string;
}
export interface SaveResult {
  lines: SaveLine[];
  /** A new Hub login's temporary password: shown once, never stored or logged. */
  password?: string;
}

/** The first of the month after `today` (`YYYY-MM-DD`): when a district change usually starts. */
export function nextMonth(today: string): string {
  const [year, month] = today.split("-").map(Number);
  return month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
}
/** "2027-02-01" as "Feb 1, 2027". */
export const dayLabel = (day: string): string => new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
