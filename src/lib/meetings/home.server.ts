import "server-only";

import { listMyMeetings, loadMeeting } from "./data.server";
import { summarizeMeeting, type MeetingSummary } from "./summary";

/**
 * Open items per meeting for the Home page, read as the signed-in person (so only the meetings they may open).
 * Returns null whenever the meetings data is not available (not connected, signed out, any error), and the Home page
 * then keeps its original behaviour.
 */
export async function meetingsSummaryForHome(): Promise<MeetingSummary[] | null> {
  try {
    const mine = await listMyMeetings();
    if (!mine.ok || mine.meetings.length === 0) return null;
    const loaded = await Promise.all(mine.meetings.map((m) => loadMeeting(m.key)));
    if (loaded.some((l) => !l.ok)) return null;
    return mine.meetings.map((m, i) => {
      const l = loaded[i];
      return summarizeMeeting(m.key, m.name, l.ok ? l.loaded.doc : {});
    });
  } catch {
    return null;
  }
}
