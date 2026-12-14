import { APP_BELL_SOURCES, type AppBellSource, type AppNotification } from "./types";

/**
 * ============================================================================
 * ASK SUNNY'S AND ASK BUBBLES' BELLS, IN THE HUB'S BELL (Pau, 11 Dec 2026)
 * ============================================================================
 *
 * "i just need it to sync to leadership hub, the notification in sunny bubble and leadership hub so tessa dont have to
 * keep switching apps", "just like how its set up for nora in approving forms", "she gets notified in 1 app and
 * syncs".
 *
 * ONLY AI TRAINING (the AI Training reviewer, leadership meeting the same day): "I don't want all of the notifications.
 * The only thing that I was requesting was if somebody submitted their AI homework in Ask Sunny, I had to go into Ask
 * Sunny to approve it." Terminations, form requests and the rest stay in each app's own bell. The apps send only
 * `ai_training_*` notes (their `lib/partner/hub-bell.ts`), and this file drops anything else an app answers.
 *
 * The Hub's bell lists the signed-in person's own AI Training notes from Ask Sunny and Ask Bubbles beside the Hub's,
 * each named by its app and opening that app's page. Opening one here, or Mark all read, marks it read in that app too
 * (`lib/partner/app-bell.server.ts` asks the app; the app applies its own rules, so a form still waiting for HR stays
 * unread until it is settled there). The number on the bell counts all three.
 *
 * ONE NOTE PER THING. The Hub already rings AI Training reviewers itself when work is submitted in an app
 * (`ai_training_submission`, item `sunny:<submission>`). A reviewer who is on that app's own list has the app's note
 * about the same submission too, so the Hub's own note is hidden behind the app's (same app, same lesson, within
 * fifteen minutes), and reading the app's note here clears both (`also`).
 *
 * Pure: no fetch, no database. Everything an app answers is checked field by field; anything unexpected is dropped.
 */

export interface AppBellItem {
  id: string;
  kind: string;
  title: string;
  body: string;
  path: string | null;
  createdAt: string;
  readAt: string | null;
  pinned: boolean;
}

export interface AppBell {
  source: AppBellSource;
  /** The app's own name, from its answer. */
  app: string;
  /** The app's address, for links to its pages. */
  baseUrl: string;
  items: AppBellItem[];
  unread: number;
}

const ITEM_LIMIT = 30;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const APP_NOTE_ID = /^(sunny|bubbles):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const SAME_SUBMISSION_MS = 15 * 60_000;
/** The only app notes the Hub's bell shows: AI Training's. */
export const isAppBellKind = (kind: string): boolean => kind.startsWith("ai_training_");
/**
 * Notes to a reviewer about work to review (or reviewed by another reviewer): they open the Hub's own review page, which
 * lists and reviews every app's submissions (`lib/ai-training/remote.ts`). The reviewer, 11 Dec 2026: "I will manage all
 * of that through the leadership hub." A note about her own lessons (submitted, reviewed) still opens the app.
 */
const HUB_REVIEW_KINDS = ["ai_training_submission", "ai_training_resubmission", "ai_training_review_done"];
export const HUB_REVIEW_PATH = "/ai-training/manage?tab=submissions";
/** The app's notes to reviewers that the Hub's own `ai_training_submission` note duplicates. */
const APP_SUBMISSION_KINDS = ["ai_training_submission", "ai_training_resubmission"];

const str = (v: unknown, max: number): string | null => (typeof v === "string" ? v.slice(0, max) : null);
const isTime = (v: unknown): v is string => typeof v === "string" && Number.isFinite(Date.parse(v));

/** An app's answer, or null when it is not one, or the person has no account there. */
export function parseAppBell(raw: unknown, source: AppBellSource, baseUrl: string): AppBell | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as { app?: unknown; account?: unknown; items?: unknown; unread?: unknown };
  if (o.account !== true || !Array.isArray(o.items)) return null;
  const items: AppBellItem[] = [];
  let dropped = false;
  for (const r of o.items.slice(0, ITEM_LIMIT)) {
    if (!r || typeof r !== "object") continue;
    const i = r as Record<string, unknown>;
    const title = str(i.title, 300)?.trim();
    if (typeof i.id !== "string" || !UUID.test(i.id) || !title || !isTime(i.createdAt)) continue;
    // AI Training only: an app that answers more (an older deploy) has the rest dropped here.
    if (typeof i.kind !== "string" || !isAppBellKind(i.kind)) {
      dropped = true;
      continue;
    }
    const path = str(i.path, 500);
    items.push({
      id: i.id.toLowerCase(),
      kind: str(i.kind, 60) ?? "",
      title,
      body: str(i.body, 300)?.trim() ?? "",
      // Only an in-app path ("/x", never "//host" or "https:"): the link always stays on that app.
      path: path && /^\/[^/\\]/.test(path) ? path : null,
      createdAt: i.createdAt,
      readAt: isTime(i.readAt) ? i.readAt : null,
      pinned: i.pinned === true,
    });
  }
  // The app's own count is used only when it answered AI Training alone; otherwise count what is shown.
  const unread = !dropped && typeof o.unread === "number" && o.unread >= 0 ? Math.floor(o.unread) : items.filter((i) => !i.readAt).length;
  return { source, app: str(o.app, 60)?.trim() || (source === "sunny" ? "Ask Sunny" : "Ask Bubbles"), baseUrl, items, unread };
}

/** "sunny:<id>": a note's id in the Hub's bell, so it never collides with the Hub's own notes. */
export const appNoteId = (source: AppBellSource, id: string): string => `${source}:${id}`;

/** The ids the Hub marks read itself, and per app the ids that app is asked to mark read. Anything else is dropped. */
export function splitNoteIds(ids: string[]): { hub: string[]; apps: Partial<Record<AppBellSource, string[]>> } {
  const hub: string[] = [];
  const apps: Partial<Record<AppBellSource, string[]>> = {};
  for (const id of ids) {
    const app = APP_NOTE_ID.exec(id);
    if (app) (apps[app[1].toLowerCase() as AppBellSource] ??= []).push(app[2].toLowerCase());
    else if (UUID.test(id)) hub.push(id);
  }
  return { hub, apps };
}

/** A note id the bell may be asked to mark read: the Hub's own, or one from an app. */
export const isNoteId = (id: unknown): id is string => typeof id === "string" && (UUID.test(id) || APP_NOTE_ID.test(id));

function sameSubmission(hub: AppNotification, bell: AppBell, item: AppBellItem): boolean {
  if (hub.kind !== "ai_training_submission" || !hub.item_id.startsWith(`${bell.source}:`)) return false;
  if (!APP_SUBMISSION_KINDS.includes(item.kind)) return false;
  if (item.body.slice(0, 140).trim() !== hub.excerpt.trim()) return false;
  const at = Date.parse(item.createdAt);
  return [hub.created_at, hub.updated_at].some((t) => Math.abs(Date.parse(t) - at) <= SAME_SUBMISSION_MS);
}

function appNote(bell: AppBell, item: AppBellItem, also: string[]): AppNotification {
  return {
    id: appNoteId(bell.source, item.id),
    kind: "app",
    meeting_key: "",
    meeting_name: bell.app,
    item_id: "",
    excerpt: item.body,
    actor_id: null,
    actor_name: null,
    count: 1,
    created_at: item.createdAt,
    updated_at: item.createdAt,
    // Pinned in the app: it stays unread there until settled, so it stays unread here too.
    read_at: item.pinned ? null : item.readAt,
    source: bell.source,
    title: item.title,
    href: HUB_REVIEW_KINDS.includes(item.kind) ? HUB_REVIEW_PATH : `${bell.baseUrl}${item.path ?? "/"}`,
    ...(item.pinned ? { pinned: true } : {}),
    ...(also.length ? { also } : {}),
  };
}

/**
 * The Hub's notes and each app's, newest first, at most `limit`, and the Hub's own notes hidden behind an app's note
 * about the same submission (`hidden`, so the count can leave them out).
 */
export function mergeBells(hub: AppNotification[], bells: AppBell[], limit = 100): { notes: AppNotification[]; hidden: AppNotification[] } {
  const hidden: AppNotification[] = [];
  const also = new Map<string, string[]>();
  for (const n of hub) {
    for (const bell of bells) {
      const match = bell.items.find((item) => sameSubmission(n, bell, item));
      if (!match) continue;
      hidden.push(n);
      const key = appNoteId(bell.source, match.id);
      also.set(key, [...(also.get(key) ?? []), n.id]);
      break;
    }
  }
  const hiddenIds = new Set(hidden.map((n) => n.id));
  const notes = [
    ...hub.filter((n) => !hiddenIds.has(n.id)),
    ...bells.flatMap((bell) => bell.items.map((item) => appNote(bell, item, also.get(appNoteId(bell.source, item.id)) ?? []))),
  ].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  return { notes: notes.slice(0, limit), hidden };
}

/** The bell's number: the Hub's unread, less its own notes shown as an app's, plus each app's unread. */
export function mergedUnread(hubUnread: number, hidden: AppNotification[], bells: AppBell[]): number {
  const hiddenUnread = hidden.filter((n) => !n.read_at).length;
  return Math.max(0, hubUnread - hiddenUnread) + bells.reduce((sum, b) => sum + b.unread, 0);
}

export const APP_BELLS: readonly AppBellSource[] = APP_BELL_SOURCES;

/**
 * A hub admin's quiet bell: mentions, to-dos given to them and colleagues' notes only (Paulyne, 14 Dec 2026: "for all admin except paulyne
 * cut the bell down to mentions and to-do adds only"). The developer (`notes_watch_all`) keeps the full bell. The
 * database applies the same rule to the Hub's own notes (`app.quiet_bell`, 20270101120000).
 */
export const isQuietBell = (roles: unknown): boolean => Array.isArray(roles) && roles.includes("hub_admin") && !roles.includes("notes_watch_all");

/** Whose bell carries the apps' notes: an AI Training reviewer's (Hub role `ai_training_editor`), never a quiet bell. */
export const isAppBellViewer = (roles: unknown): boolean => Array.isArray(roles) && roles.includes("ai_training_editor") && !isQuietBell(roles);
