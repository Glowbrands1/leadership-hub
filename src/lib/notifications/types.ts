/** One in-app note, as public.notifications_list returns it. */
export interface AppNotification {
  id: string;
  kind: NotificationKind;
  /** The meeting the note is about; "" for a note that belongs to no meeting (an AI Training submission). */
  meeting_key: string;
  /** The meeting's name, or "AI Training". */
  meeting_name: string;
  item_id: string;
  /** Plain text, at most 140 characters (500 for a note; the database enforces it; the page renders it as text only). */
  excerpt: string;
  actor_id: string | null;
  actor_name: string | null;
  /** How many changes this one note stands for (unread notes about the same item are folded). */
  count: number;
  created_at: string;
  updated_at: string;
  read_at: string | null;
  /**
   * Only on a note from Ask Sunny or Ask Bubbles (kind "app", see `lib/notifications/app-bells.ts`): which app, its
   * own title, the page it opens there (absolute), whether that app keeps it unread until its matter is settled, and
   * the Hub's own notes about the same thing that reading it here also clears.
   */
  source?: AppBellSource;
  title?: string;
  href?: string | null;
  pinned?: boolean;
  also?: string[];
}

/** The apps whose bells the Hub's bell carries (Pau, 11 Dec 2026: "she gets notified in 1 app and syncs"). */
export const APP_BELL_SOURCES = ["sunny", "bubbles"] as const;
export type AppBellSource = (typeof APP_BELL_SOURCES)[number];

/** Kinds a person can switch on or off. */
export const PREF_KINDS = ["mention", "todo_assigned", "rock_added", "rock_changed", "issue_added", "issue_solved", "item_added", "item_resolved", "item_archived", "schedule_changed", "recap_saved", "ai_suggestion", "edited", "message", "ai_training_submission"] as const;
export type PrefKind = (typeof PREF_KINDS)[number];
/**
 * The kinds shown on the settings page: only what the hub actually sends today. "An assistant suggestion is waiting"
 * and "Someone edits something of mine" are kept in the database but nothing produces them, so they are not offered.
 */
export const VISIBLE_PREF_KINDS: readonly PrefKind[] = PREF_KINDS.filter((k) => k !== "ai_suggestion" && k !== "edited");
/** "more" is the "and N more" note that replaces a flood; "app" is a note from Ask Sunny or Ask Bubbles. Neither has a switch. */
export type NotificationKind = PrefKind | "more" | "app";

export type NotificationPrefs = Record<PrefKind, boolean>;

export type NotificationsResult = { ok: true; notifications: AppNotification[]; /** A hub admin's quiet bell (`isQuietBell`). */ quiet?: boolean } | { ok: false; reason: "not-configured" | "unavailable" };

/** What happened to one recipient of a note (public.send_note). */
export type NoteStatus = "sent" | "already_sent" | "not_in_meeting" | "muted" | "self";
export type NoteResult =
  | { ok: true; results: { id: string; name: string; status: NoteStatus }[] }
  | { ok: false; reason: "limit" | "forbidden" | "invalid" | "unavailable" };
