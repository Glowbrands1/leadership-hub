/** One in-app note, as public.notifications_list returns it. */
export interface AppNotification {
  id: string;
  kind: NotificationKind;
  meeting_key: string;
  meeting_name: string;
  item_id: string;
  /** Plain text, at most 140 characters (the database enforces it; the page renders it as text only). */
  excerpt: string;
  actor_id: string | null;
  actor_name: string | null;
  /** How many changes this one note stands for (unread notes about the same item are folded). */
  count: number;
  created_at: string;
  updated_at: string;
  read_at: string | null;
}

/** Kinds a person can switch on or off. */
export const PREF_KINDS = ["mention", "todo_assigned", "rock_added", "rock_changed", "issue_added", "issue_solved", "recap_saved", "ai_suggestion", "edited"] as const;
export type PrefKind = (typeof PREF_KINDS)[number];
/** "more" is the "and N more" note that replaces a flood; it has no switch. */
export type NotificationKind = PrefKind | "more";

export type NotificationPrefs = Record<PrefKind, boolean>;

export type NotificationsResult = { ok: true; notifications: AppNotification[] } | { ok: false; reason: "not-configured" | "unavailable" };
