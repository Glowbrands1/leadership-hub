import { MEETING_CATALOG, MEETING_KEYS, type MeetingKey } from "./config";

/**
 * Only a meeting's attendees open it (the owner, 27 Nov 2026: "make sure only attendees of that meeting can access that
 * page, if not attendee it will show "you are not an attendee of this meeting""). Admins open every meeting (the owner,
 * same day: "should admins be able to open every meeting? - yes for all 3 apps").
 *
 * Who may open a meeting is the database's decision (app.has_role_for: the meeting's role, a name on its
 * attendee list (MEMBERS, l10.meeting_members), or hub_admin), made for the
 * signed-in person on every read; a page, panel or assistant tool that is refused says exactly NOT_ATTENDEE, and shows
 * nothing of the meeting. Pure.
 */
export const NOT_ATTENDEE = "You are not an attendee of this meeting";

/** What an assistant tool returns for a meeting the person may not open: the exact words, and no detail. */
export const NOT_ATTENDEE_FOR_MODEL = `${NOT_ATTENDEE}. Tell the person exactly that, and share nothing about this meeting: not its time, attendees or content.`;

/** "BCS DM", "the bcs-dm l10", "Maintenance" -> letters and digits only, to match a meeting's key or name. */
const squash = (s: string) => s.toLowerCase().replace(/\bthe\b|\bl10s?\b/g, "").replace(/[^a-z0-9]/g, "");

/** The real meeting a question names (by key or catalog name), whether or not this person may open it; null if none. */
export function meetingNamed(named: string | undefined | null): MeetingKey | null {
  const q = named ? squash(named) : "";
  if (!q) return null;
  const exact = MEETING_KEYS.find((k) => squash(k) === q || squash(MEETING_CATALOG[k].name) === q);
  if (exact) return exact;
  const partial = MEETING_KEYS.filter((k) => squash(MEETING_CATALOG[k].name).includes(q) || squash(k).includes(q));
  return partial.length === 1 ? partial[0] : null;
}
