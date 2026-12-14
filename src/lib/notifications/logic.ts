import { PREF_KINDS, type AppNotification, type NotificationKind, type NotificationPrefs, type PrefKind } from "./types";

/** Defaults, mirroring app.notification_default in the database (decision 1). */
export const DEFAULT_PREFS: NotificationPrefs = {
  mention: true,
  todo_assigned: true,
  rock_added: true,
  rock_changed: true,
  issue_added: true,
  issue_solved: true,
  item_added: true,
  item_resolved: true,
  item_archived: true,
  schedule_changed: true,
  recap_saved: true,
  ai_suggestion: true,
  edited: false,
  message: true,
  ai_training_submission: true,
};

export const KIND_LABEL: Record<PrefKind, { title: string; hint: string }> = {
  mention: { title: "Someone mentions me", hint: "When a person picks your name with @ in a meeting." },
  todo_assigned: { title: "A to-do is given to me", hint: "When someone else adds or reassigns a to-do to you." },
  rock_added: { title: "A rock is added for me", hint: "When a rock is created with you as its owner." },
  rock_changed: { title: "A rock of mine changes", hint: "Its status changes, or a milestone is added, ticked or removed." },
  issue_added: { title: "An issue is added", hint: "Any new issue in a meeting you attend." },
  issue_solved: { title: "An issue is solved", hint: "In a meeting you attend." },
  item_added: { title: "A to-do, rock or headline is added", hint: "In a meeting you attend. If it is yours, you get the to-do or rock note instead." },
  item_resolved: { title: "A to-do or rock is done", hint: "A to-do is ticked done or a rock is marked done, in a meeting you attend." },
  item_archived: { title: "A rock is archived", hint: "In a meeting you attend." },
  schedule_changed: { title: "A meeting's time changes", hint: "Every week or for one date, in a meeting you attend, from any of the three apps." },
  recap_saved: { title: "A recap is saved", hint: "When a meeting you attend ends and its recap is saved." },
  ai_suggestion: { title: "An assistant suggestion is waiting", hint: "Only once assistant suggestions exist; nothing is sent today." },
  edited: { title: "Someone edits something of mine", hint: "Off by default. Not sent yet." },
  message: { title: "Someone sends me a note", hint: "A short note a teammate sends you, for example through the Leadership Assistant." },
  ai_training_submission: { title: "AI Training work is waiting for review", hint: "For AI Training reviewers: someone submits their work, or sends it back after changes." },
};

export function isPrefKind(v: unknown): v is PrefKind {
  return typeof v === "string" && (PREF_KINDS as readonly string[]).includes(v);
}

const KINDS: readonly string[] = [...PREF_KINDS, "more"];

/** What a meeting-activity note is about, from its item id ("todos:<id>", "rocks:<id>", "headlines:<id>"). */
function itemNoun(itemId: string | undefined): string {
  const list = (itemId ?? "").split(":")[0];
  return list === "todos" ? "a to-do" : list === "rocks" ? "a rock" : list === "headlines" ? "a headline" : list === "issues" ? "an issue" : "an item";
}

/** " in Ask Sunny" / " in Ask Bubbles" for AI Training work submitted there (item id "sunny:<id>" / "bubbles:<id>"). */
function remoteSuffix(itemId: string | undefined): string {
  const app = (itemId ?? "").split(":");
  if (app.length < 2) return "";
  return app[0] === "sunny" ? " in Ask Sunny" : app[0] === "bubbles" ? " in Ask Bubbles" : "";
}

/** What the note says, without the excerpt. Plain text. */
export function headline(n: Pick<AppNotification, "kind" | "actor_name" | "count"> & { item_id?: string; title?: string }): string {
  // A note from Ask Sunny or Ask Bubbles says what that app's own bell says.
  if (n.kind === "app") return n.title?.trim() || "Activity";
  const who = n.actor_name?.trim() || "Someone";
  const what = itemNoun(n.item_id);
  const base: Record<NotificationKind, string> = {
    mention: `${who} mentioned you`,
    todo_assigned: `${who} gave you a to-do`,
    rock_added: `${who} added a rock for you`,
    rock_changed: `${who} changed a rock of yours`,
    issue_added: `${who} added an issue`,
    issue_solved: `${who} solved an issue`,
    item_added: `${who} added ${what}`,
    item_resolved: `${who} completed ${what}`,
    item_archived: `${who} archived ${what}`,
    schedule_changed: `${who} changed the meeting time`,
    recap_saved: `A recap was saved`,
    ai_suggestion: `A suggestion is waiting for you`,
    edited: `${who} edited something of yours`,
    message: `${who} sent you a note`,
    app: `Activity`,
    ai_training_submission: `${who} submitted their AI Training work${remoteSuffix(n.item_id)}`,
    more: `More activity`,
  };
  const text = base[n.kind] ?? "Activity";
  return n.count > 1 && n.kind !== "more" ? `${text} (${n.count} times)` : text;
}

/**
 * The page a note opens: the meeting (its own access check still applies), the Calendar for a time change, or AI
 * Training's submissions to review. A note from Ask Sunny or Ask Bubbles opens its page in that app.
 */
export function noteHref(n: Pick<AppNotification, "meeting_key"> & { kind?: NotificationKind; href?: string | null }): string {
  // A note from Ask Sunny or Ask Bubbles opens that app's own page, where its own sign-in and checks apply.
  if (n.kind === "app") return n.href || "/notifications";
  if (n.kind === "schedule_changed") return "/meetings/calendar";
  if (n.kind === "ai_training_submission") return "/ai-training/manage?tab=submissions";
  return /^[a-z][a-z-]*$/.test(n.meeting_key) ? `/meetings/${n.meeting_key}` : "/meetings";
}

/** "Just now", "5 min ago", "3 h ago", "2 d ago", then a date. */
export function timeAgo(iso: string, now: number): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return "Just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} d ago`;
  return new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Chicago" });
}

/** The number on the bell: nothing at 0, "99+" above 99. */
export function badgeText(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return "";
  return count > 99 ? "99+" : String(Math.floor(count));
}

/** Validates what the database returned; anything unexpected is dropped rather than shown. */
export function parseNotifications(data: unknown): AppNotification[] | null {
  if (!Array.isArray(data)) return null;
  const out: AppNotification[] = [];
  for (const r of data) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    if (typeof o.id !== "string" || typeof o.kind !== "string" || !KINDS.includes(o.kind) || typeof o.meeting_key !== "string") continue;
    out.push({
      id: o.id,
      kind: o.kind as NotificationKind,
      meeting_key: o.meeting_key,
      meeting_name: typeof o.meeting_name === "string" ? o.meeting_name : o.meeting_key,
      item_id: typeof o.item_id === "string" ? o.item_id : "",
      excerpt: typeof o.excerpt === "string" ? o.excerpt.slice(0, o.kind === "message" ? 500 : 140) : "",
      actor_id: typeof o.actor_id === "string" ? o.actor_id : null,
      actor_name: typeof o.actor_name === "string" ? o.actor_name : null,
      count: typeof o.count === "number" && o.count >= 1 ? Math.floor(o.count) : 1,
      created_at: typeof o.created_at === "string" ? o.created_at : "",
      updated_at: typeof o.updated_at === "string" ? o.updated_at : typeof o.created_at === "string" ? o.created_at : "",
      read_at: typeof o.read_at === "string" ? o.read_at : null,
    });
  }
  return out;
}

export function parsePrefs(data: unknown): NotificationPrefs | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const o = data as Record<string, unknown>;
  const prefs = { ...DEFAULT_PREFS };
  for (const k of PREF_KINDS) if (typeof o[k] === "boolean") prefs[k] = o[k];
  return prefs;
}
